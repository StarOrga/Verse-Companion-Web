//! Starscape Wallpaper — a tiny native Windows tray app that rotates the desktop
//! background through the Verse Companion "Starscape" gallery (original-
//! resolution RSI news art), with an optional crossfade and one-click autostart.
//!
//! Design goals: no window, tiny RAM (native, no runtime), no settings required.
//! A background thread prefetches the next few images to disk so a switch never
//! stalls on a download.

// No console for the app itself; the test harness keeps the console subsystem so
// `cargo test` output is never swallowed.
#![cfg_attr(not(test), windows_subsystem = "windows")]

mod auth;
mod constellations;
mod crypto;
mod gfx;
mod live;
mod log;
mod net;
mod rotation;
mod screensaver;
mod session;
mod starmap;
mod telemetry;
mod update;
mod util;
mod verse;

use std::collections::VecDeque;
use std::ffi::c_void;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::SystemInformation::GetTickCount;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows_sys::Win32::UI::Shell::{
    Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_TIP, NIM_ADD, NIM_DELETE, NOTIFYICONDATAW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DestroyWindow,
    DispatchMessageW, GetCursorPos, GetMessageW, GetSystemMetrics, LoadIconW, MF_GRAYED, MF_POPUP,
    PostMessageW, PostQuitMessage, RegisterClassW, SetForegroundWindow, SetTimer, TrackPopupMenu,
    TranslateMessage, HICON, IDI_APPLICATION, MF_CHECKED, MF_SEPARATOR, MF_STRING, MSG,
    SM_CXSCREEN, SM_CYSCREEN, TPM_NONOTIFY, TPM_RETURNCMD, TPM_RIGHTBUTTON, WM_APP, WM_DESTROY,
    WM_LBUTTONDBLCLK, WM_RBUTTONUP, WM_TIMER, WNDCLASSW, WS_OVERLAPPED,
};

use util::{Channel, Config, Mode, RingPref, WallpaperSource};

// ---- messages / ids ----
const WM_TRAY: u32 = WM_APP + 1;
const WM_IMG_READY: u32 = WM_APP + 2;
const WM_SUMMARY_READY: u32 = WM_APP + 3;
/// A verified update was written over the running exe → relaunch into it.
const WM_UPDATE_RESTART: u32 = WM_APP + 4;
/// The website sign-in completed → bring the app forward and open the tray menu.
const WM_UPDATE_FOREGROUND: u32 = WM_APP + 5;
const TIMER_ROTATE: usize = 1;
const TIMER_IDLE: usize = 2;
/// Once a minute: LIVE-day meteor shower start/end, pinned-constellation restore.
const TIMER_VERSE: usize = 3;
const VERSE_POLL_MS: u32 = 60_000;
const IDLE_POLL_MS: u32 = 2_000;
const TRAY_UID: u32 = 1;

/// Let the desktop settle before the first update check — the wallpaper matters
/// more at startup than the version does.
const UPDATE_FIRST_DELAY_SECS: u64 = 20;
/// Re-check cadence. Matches the data-uploader's `UPDATE_POLL_MS` (6 h): a
/// restart-gated native updater need not be as eager as the web app's poll.
const UPDATE_POLL_SECS: u64 = 6 * 60 * 60;

const ID_NEXT: usize = 1;
const ID_PAUSE: usize = 2;
const ID_FADE: usize = 3;
const ID_AUTOSTART: usize = 4;
const ID_STARSCAPE: usize = 5;
const ID_QUIT: usize = 6;
const ID_MODE_WALLPAPER: usize = 7;
const ID_MODE_SCREENSAVER: usize = 8;
const ID_MODE_BOTH: usize = 9;
const ID_DELAY_5: usize = 10;
const ID_DELAY_10: usize = 11;
const ID_DELAY_15: usize = 12;
const ID_DELAY_30: usize = 13;
const ID_DELAY_60: usize = 14;
const ID_SUMMARY_ON_BOOT: usize = 15;
const ID_SUMMARY_NOW: usize = 16;
const ID_UPDATE: usize = 17;
const ID_TELEMETRY: usize = 18;
// Update-ring picker. `ID_RING_AUTO` is the default and the first entry; the
// three pinned rings follow in alpha → beta → stable order.
const ID_RING_AUTO: usize = 19;
const ID_RING_ALPHA: usize = 20;
const ID_RING_BETA: usize = 21;
const ID_RING_STABLE: usize = 22;
// Which slice of the gallery the rotation draws from (see `WallpaperSource`).
const ID_SOURCE_ALL: usize = 23;
const ID_SOURCE_TOP: usize = 24;
const ID_SOURCE_MINE: usize = 25;
// Account: the sign-in surface the tray never had. Without it a signed-out
// install that is otherwise up to date has no clickable entry at all, so the
// ring it is entitled to can never be resolved.
const ID_ACCOUNT_SIGNIN: usize = 26;
const ID_ACCOUNT_SIGNOUT: usize = 27;

const STARSCAPE_URL: &str = "https://versecompanion-alpha.vercel.app/verse/gallery";
/// Filename of the fetched weekly Verse-News summary image inside the cache dir.
const SUMMARY_FILE: &str = "summary.png";

struct Ui {
    cfg: Config,
    shown: bool,
}

static UI: OnceLock<Mutex<Ui>> = OnceLock::new();
static QUEUE: OnceLock<Arc<Mutex<VecDeque<PathBuf>>>> = OnceLock::new();
/// The single-instance mutex handle, kept so a self-update can release it before
/// launching the replacement (the successor would otherwise see the name taken
/// and exit immediately). Stored as `isize` because a raw HANDLE is not `Sync`.
static SINGLETON: OnceLock<isize> = OnceLock::new();
/// True while the tray popup menu owns the UI thread. `TrackPopupMenu` runs its
/// own modal message loop that DISPATCHES to this window, so a posted
/// `WM_UPDATE_RESTART` can arrive mid-popup — and destroying the window under an
/// active popup is undefined. The relaunch is simply deferred instead: the new
/// build is already on disk, so it takes effect on the next start either way.
static MENU_OPEN: AtomicBool = AtomicBool::new(false);
/// Set when a relaunch arrived while [`MENU_OPEN`] — replayed as soon as the
/// popup closes, so the interactive path (click → sign in → menu → download
/// finishes) still relaunches immediately instead of waiting for the next start.
static RESTART_PENDING: AtomicBool = AtomicBool::new(false);
/// Bumped whenever the image selection (or the account behind it) changes. The
/// prefetch thread compares it once per cycle and rebuilds its list when it
/// moved — a plain "current source" copy would not do, because signing in
/// changes what "my upvotes" resolves to without changing the source itself.
static SOURCE_EPOCH: AtomicU32 = AtomicU32::new(0);

fn ui() -> &'static Mutex<Ui> {
    UI.get().expect("UI not initialised")
}
fn queue() -> &'static Arc<Mutex<VecDeque<PathBuf>>> {
    QUEUE.get().expect("QUEUE not initialised")
}

/// Tell the prefetch thread that what it should be downloading has changed.
fn bump_source_epoch() {
    SOURCE_EPOCH.fetch_add(1, Ordering::SeqCst);
}

/// Pick a localized label (DE for German UI language, EN otherwise).
fn t(de: &str, en: &str) -> String {
    util::t(de, en)
}

fn main() {
    // Diagnostics first: without this a startup failure (GDI+, window, a panic
    // under `panic = "abort"`) vanishes with no feedback — "it just doesn't start".
    log::install_panic_hook();
    log::line("startup: launching");
    // Before any window exists: physical-pixel coordinates everywhere, so the
    // live/meteor animation is not bitmap-stretched at 125-150 % scaling.
    util::enable_dpi_awareness();

    // One instance only (autostart + a manual launch must not double up).
    let Some(singleton) = util::acquire_single_instance() else {
        log::line("startup: another instance already running — exiting");
        return;
    };
    let _ = SINGLETON.set(singleton as isize);

    // Drop the previous build if we just relaunched into a self-update. Safe to
    // do here: the old image is no longer mapped by this process.
    update::cleanup_backup();

    let token = gfx::startup();
    util::set_fill_style();
    let (mut cfg, existed) = Config::load();
    // Arm the panic recorder as early as the config allows. The hook above is
    // already installed, but it refuses to write anything until consent is
    // known — and a crash during tray/window setup ("it just doesn't start") is
    // exactly the one worth having.
    telemetry::set_enabled(cfg.telemetry);
    if !existed {
        // Brand-new install → default to autostart ON (net effect: new installs
        // get it; nobody with an existing config is silently opted in later).
        util::set_autostart(true);
        cfg.autostart_initialized = true;
        cfg.save();
        log::line("startup: first run — autostart default applied");
    } else if !cfg.autostart_initialized {
        // Returning user from before this migration existed — respect their
        // current choice, just mark the migration done so it never re-applies.
        cfg.autostart_initialized = true;
        cfg.save();
        log::line("startup: existing install migrated — autostart choice preserved");
    }
    // Whatever exe the user launched IS the install now (we hold the singleton
    // mutex). An enabled Run entry still pointing at a previous download would
    // resurrect the old build on every boot — observed with 0.4.0 → 0.4.1.
    if util::refresh_autostart_path() {
        log::line("startup: autostart re-pointed at this exe (it registered a different path)");
    }

    // Update ring: the PREFERENCE decides (see `update::resolve_preference`).
    // Default is "follow the highest ring this account's role allows", which the
    // server's own clamp resolves — a `-beta`/`-alpha` download still pins that
    // ring, but only on a genuine first run, and the tray can change it later.
    let pref = update::resolve_preference(cfg.channel_pref, !existed);
    if pref != cfg.channel_pref {
        cfg.channel_pref = pref;
        cfg.save();
    }
    update::init(cfg.channel_pref, cfg.channel);
    log::line(&format!(
        "startup: update ring preference {} (last resolved: {})",
        cfg.channel_pref.as_key(),
        cfg.channel.as_str()
    ));

    QUEUE.get_or_init(|| Arc::new(Mutex::new(VecDeque::new())));

    unsafe { run(cfg) };
    log::line("shutdown: message loop ended");
    gfx::shutdown(token);
}

unsafe fn run(cfg: Config) {
    let hinst = GetModuleHandleW(std::ptr::null());
    let class_name = util::wide("SccWallpaperMain");

    let mut wc: WNDCLASSW = std::mem::zeroed();
    wc.lpfnWndProc = Some(wndproc);
    wc.hInstance = hinst;
    wc.lpszClassName = class_name.as_ptr();
    RegisterClassW(&wc);

    // A normal but never-shown window: hosts the tray icon, timer and messages.
    let title = util::wide("Starscape Wallpaper");
    let hwnd = CreateWindowExW(
        0,
        class_name.as_ptr(),
        title.as_ptr(),
        WS_OVERLAPPED,
        0,
        0,
        0,
        0,
        std::ptr::null_mut(),
        std::ptr::null_mut(),
        hinst,
        std::ptr::null(),
    );
    if hwnd.is_null() {
        log::line("startup: main window creation failed — cannot host the tray icon");
        return;
    }

    // Always show *some* tray icon. If the embedded .ico fails to parse the app
    // would otherwise run with an invisible icon and look like it never started.
    let mut hicon = gfx::load_tray_icon();
    if hicon.is_null() {
        log::line("tray: embedded icon unavailable — using system fallback icon");
        hicon = LoadIconW(std::ptr::null_mut(), IDI_APPLICATION);
    }
    UI.get_or_init(|| Mutex::new(Ui { cfg, shown: false }));

    add_tray_icon(hwnd, hicon);
    log::line("startup: tray icon added, entering message loop");
    SetTimer(hwnd, TIMER_ROTATE, cfg.interval_min * 60_000, None);
    SetTimer(hwnd, TIMER_IDLE, IDLE_POLL_MS, None);

    let hwnd_isize = hwnd as isize;

    // Weekly Verse-News summary as the FIRST wallpaper after boot (once per
    // day, regardless of mode — this is the "informed after PC start" moment,
    // shown while the user is actively at the login/desktop, never as a
    // screensaver). Optimistically gate the normal first-gallery-image
    // bootstrap (WM_IMG_READY) until the summary resolves or times out.
    let today = util::today_yyyymmdd();
    let due = cfg.summary_on_boot && cfg.summary_last_shown != today;
    if due {
        ui().lock().unwrap().shown = true;
        log::line("startup: weekly Verse News summary due — fetching before first gallery image");
        spawn_summary_fetch(hwnd_isize, true);
    }

    // Background prefetch thread.
    let q = Arc::clone(queue());
    std::thread::spawn(move || prefetch_loop(hwnd_isize, q));

    // Background update thread — silent by design: it never opens a browser and
    // never shows a notification. Its only visible effect is the tray-menu
    // readout, plus a seamless relaunch when a verified newer build lands.
    spawn_update_loop(hwnd_isize);

    // "Meine Sternbilder": the signed-in user's earned constellations, streak
    // rewards and the LIVE-day meteor shower (src/constellations.rs).
    constellations::spawn_fetch_loop(hwnd_isize);
    SetTimer(hwnd, TIMER_VERSE, VERSE_POLL_MS, None);

    // Anonymous telemetry: flush a panic the previous run recorded, then report
    // this launch. Same signed ingest path and same opt-out contract as the
    // other desktop clients (see src/telemetry.rs). Its own thread, delayed, so
    // it never competes with the first wallpaper fetch.
    telemetry::start(cfg);

    // Message loop.
    let mut msg: MSG = std::mem::zeroed();
    while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
}

unsafe fn add_tray_icon(hwnd: HWND, hicon: HICON) {
    let mut nid: NOTIFYICONDATAW = std::mem::zeroed();
    nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
    nid.hWnd = hwnd;
    nid.uID = TRAY_UID;
    nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    nid.uCallbackMessage = WM_TRAY;
    nid.hIcon = hicon;
    let tip: Vec<u16> = "Starscape Wallpaper".encode_utf16().collect();
    for (i, ch) in tip.iter().enumerate().take(nid.szTip.len() - 1) {
        nid.szTip[i] = *ch;
    }
    Shell_NotifyIconW(NIM_ADD, &nid);
}

unsafe fn remove_tray_icon(hwnd: HWND) {
    let mut nid: NOTIFYICONDATAW = std::mem::zeroed();
    nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
    nid.hWnd = hwnd;
    nid.uID = TRAY_UID;
    Shell_NotifyIconW(NIM_DELETE, &nid);
}

extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    unsafe {
        match msg {
            WM_TRAY => {
                let event = (lp as u32) & 0xFFFF;
                if event == WM_RBUTTONUP {
                    show_menu(hwnd);
                } else if event == WM_LBUTTONDBLCLK {
                    apply_next_by_user();
                }
                0
            }
            constellations::WM_VERSE_READY => {
                constellations::evaluate(hwnd as isize);
                0
            }
            constellations::WM_VERSE_RENDERED => {
                let fade = ui().lock().unwrap().cfg.fade;
                constellations::on_rendered(lp, fade);
                ui().lock().unwrap().shown = true;
                0
            }
            WM_IMG_READY => {
                // `wparam` = "this is the first image of a freshly picked
                // selection" — see `prefetch_loop`.
                let fresh_selection = wp != 0;
                let (need, wants_wp) = {
                    let u = ui().lock().unwrap();
                    (!u.shown, u.cfg.mode.wants_wallpaper())
                };
                if fresh_selection && wants_wp && !screensaver::is_active() {
                    // Show what was just picked instead of waiting out a
                    // rotation interval that may be half an hour away. This
                    // deliberately ignores `paused`: pausing stops the TIMER,
                    // it does not refuse a change the user asked for by hand.
                    apply_next_by_user();
                } else if need && constellations::holds_desktop() {
                    // A pinned constellation / meteor shower owns the desktop;
                    // it is re-applied once the explorer data arrives.
                    ui().lock().unwrap().shown = true;
                } else if need {
                    if wants_wp {
                        apply_next();
                    } else {
                        // Screensaver-only: never auto-apply a desktop background,
                        // but stop re-checking every prefetch tick.
                        ui().lock().unwrap().shown = true;
                    }
                }
                0
            }
            WM_SUMMARY_READY => {
                let ok = wp != 0;
                let boot_flow = lp == 0;
                if ok {
                    let dest = util::cache_dir().join(SUMMARY_FILE);
                    let fade = ui().lock().unwrap().cfg.fade;
                    gfx::crossfade_set(&dest, fade);
                    let mut u = ui().lock().unwrap();
                    u.shown = true;
                    u.cfg.summary_last_shown = util::today_yyyymmdd();
                    u.cfg.save();
                    log::line("summary: applied as wallpaper");
                } else if boot_flow && constellations::holds_desktop() {
                    log::line("summary: fetch failed at boot — pinned constellation stays");
                } else if boot_flow {
                    ui().lock().unwrap().shown = false;
                    apply_next();
                    log::line("summary: fetch failed/timed out at boot — falling back to gallery image");
                } else {
                    log::line("summary: on-demand fetch failed — wallpaper unchanged");
                }
                0
            }
            WM_UPDATE_FOREGROUND => {
                // The website sign-in just finished. Bring the app forward and
                // open the tray menu, so the user lands back where they started
                // instead of hunting for the tray icon. This is the ONLY unasked
                // surface the updater ever shows, and it is a direct reply to the
                // user's own tray click — the periodic poll never gets here.
                util::force_foreground(hwnd);
                if !MENU_OPEN.load(Ordering::SeqCst) {
                    show_menu(hwnd);
                }
                0
            }
            WM_UPDATE_RESTART => {
                if screensaver::is_active() {
                    // Never yank a fullscreen slideshow away. The new exe is
                    // already on disk, so it takes effect on the next start.
                    log::line("update: screensaver on screen — relaunch deferred to next start");
                    return 0;
                }
                if MENU_OPEN.load(Ordering::SeqCst) {
                    // Dispatched from inside TrackPopupMenu's modal loop —
                    // tearing the window down here would destroy the window the
                    // popup is tracking. See MENU_OPEN / RESTART_PENDING.
                    RESTART_PENDING.store(true, Ordering::SeqCst);
                    log::line("update: tray menu open — relaunch queued until it closes");
                    return 0;
                }
                restart_into_update(hwnd);
                0
            }
            WM_TIMER => {
                if wp == TIMER_ROTATE {
                    let (paused, wants_wp) = {
                        let u = ui().lock().unwrap();
                        (u.cfg.paused, u.cfg.mode.wants_wallpaper())
                    };
                    // Skip while the screensaver is up (Both mode): a crossfade
                    // overlay underneath would flash over the fullscreen saver.
                    if !paused
                        && wants_wp
                        && !screensaver::is_active()
                        && !constellations::holds_desktop()
                    {
                        apply_next();
                    }
                } else if wp == TIMER_VERSE {
                    constellations::evaluate(hwnd as isize);
                } else if wp == TIMER_IDLE {
                    let (wants_ss, after_min) = {
                        let u = ui().lock().unwrap();
                        (u.cfg.mode.wants_screensaver(), u.cfg.screensaver_after_min)
                    };
                    if wants_ss && idle_ms() >= (after_min as u64) * 60_000 {
                        log::line("screensaver: idle threshold reached — launching");
                        screensaver::run();
                        log::line("screensaver: dismissed, resuming normal operation");
                    }
                }
                0
            }
            WM_DESTROY => {
                remove_tray_icon(hwnd);
                PostQuitMessage(0);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wp, lp),
        }
    }
}

/// Milliseconds since the last system-wide keyboard/mouse input, via
/// `GetLastInputInfo`. Used only for the screensaver idle trigger. `GetTickCount`
/// wraps every ~49.7 days; `wrapping_sub` keeps that harmless for this purpose.
fn idle_ms() -> u64 {
    unsafe {
        let mut lii: LASTINPUTINFO = std::mem::zeroed();
        lii.cbSize = std::mem::size_of::<LASTINPUTINFO>() as u32;
        if GetLastInputInfo(&mut lii) == 0 {
            return 0;
        }
        GetTickCount().wrapping_sub(lii.dwTime) as u64
    }
}

/// Fetch the weekly Verse-News summary image on a background thread and post
/// [`WM_SUMMARY_READY`] back to the UI thread once resolved (`wparam` = success
/// flag, `lparam` = 0 for the boot flow / 1 for an on-demand "show now" fetch).
/// For the boot flow only, a companion timeout thread releases the gate after
/// ~12s if the fetch is still pending, so the desktop is never stuck blank.
fn spawn_summary_fetch(hwnd_isize: isize, boot_flow: bool) {
    let resolved = Arc::new(AtomicBool::new(false));

    let r1 = Arc::clone(&resolved);
    std::thread::spawn(move || {
        let (w, h) = unsafe {
            (
                GetSystemMetrics(SM_CXSCREEN).max(1) as u32,
                GetSystemMetrics(SM_CYSCREEN).max(1) as u32,
            )
        };
        let dest = util::cache_dir().join(SUMMARY_FILE);
        let ok = net::fetch_summary_image(&dest, w, h);
        log::line(&format!("summary: fetch {}", if ok { "succeeded" } else { "failed" }));
        if !r1.swap(true, Ordering::SeqCst) {
            let lp = if boot_flow { 0 } else { 1 };
            unsafe {
                PostMessageW(hwnd_isize as *mut c_void, WM_SUMMARY_READY, ok as usize, lp);
            }
        }
    });

    if boot_flow {
        let r2 = Arc::clone(&resolved);
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(12));
            if !r2.swap(true, Ordering::SeqCst) {
                log::line("summary: fetch still pending after 12s — releasing gate to gallery");
                unsafe {
                    PostMessageW(hwnd_isize as *mut c_void, WM_SUMMARY_READY, 0, 0);
                }
            }
        });
    }
}

// ---------------- Self-update ----------------

/// Periodic, entirely silent update poll on its own thread.
///
/// The ring is deliberately NOT captured here: this thread sleeps for 6 h at a
/// time, and a ring picked in the tray meanwhile has to take effect on the next
/// poll. `update::run_cycle` reads the live preference instead.
fn spawn_update_loop(hwnd_isize: isize) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(UPDATE_FIRST_DELAY_SECS));
        loop {
            run_update_cycle(hwnd_isize, false);
            std::thread::sleep(Duration::from_secs(UPDATE_POLL_SECS));
        }
    });
}

/// Run one check/install cycle and post the UI-thread follow-ups it asks for.
/// `interactive` (tray click only) additionally permits a browser sign-in.
fn run_update_cycle(hwnd_isize: isize, interactive: bool) {
    let hwnd = hwnd_isize as *mut c_void;
    let signed_in = || unsafe {
        PostMessageW(hwnd, WM_UPDATE_FOREGROUND, 0, 0);
    };
    if update::run_cycle(interactive, &signed_in) {
        unsafe {
            PostMessageW(hwnd, WM_UPDATE_RESTART, 0, 0);
        }
    }
}

/// Relaunch into the freshly written executable.
///
/// Order matters: drop the tray icon (so no ghost is left in the notification
/// area), release the single-instance mutex (or the successor exits on sight of
/// it), then spawn and tear this instance down.
unsafe fn restart_into_update(hwnd: HWND) {
    remove_tray_icon(hwnd);
    if let Some(&h) = SINGLETON.get() {
        if h != 0 {
            CloseHandle(h as HANDLE);
        }
    }
    match std::env::current_exe().map(std::process::Command::new) {
        Ok(mut cmd) => match cmd.spawn() {
            Ok(_) => log::line("update: relaunched into the new build"),
            Err(e) => log::line(&format!("update: relaunch failed ({e}) — new build starts next time")),
        },
        Err(e) => log::line(&format!("update: current_exe() failed ({e}) — cannot relaunch")),
    }
    DestroyWindow(hwnd);
}

/// Pop the next ready image and apply it (crossfade if enabled).
/// A gallery image the USER asked for (tray "Next", double-click, a new image
/// selection): it unpins a constellation and ends today's meteor shower first.
fn apply_next_by_user() {
    constellations::release_for_gallery();
    apply_next();
}

fn apply_next() {
    let path = queue().lock().unwrap().pop_front();
    let Some(path) = path else { return };
    let fade = {
        let mut u = ui().lock().unwrap();
        u.shown = true;
        u.cfg.fade
    };
    gfx::crossfade_set(&path, fade);
}

/// Name shown in the greyed header row of the tray menu (the uploader shows
/// "SC Data Uploader" in the same place).
const APP_NAME: &str = "Starscape";

/// Opt this process's native popup menus into the system dark theme, which is
/// what the Electron-built Data Uploader menu does (it follows the OS theme).
/// Uses the undocumented uxtheme ordinals 135 (SetPreferredAppMode) and 136
/// (FlushMenuThemes); every failure is silent and leaves the classic menu.
unsafe fn allow_dark_menus() {
    use std::sync::Once;
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let name = util::wide("uxtheme.dll");
        let lib = LoadLibraryW(name.as_ptr());
        if lib.is_null() {
            return;
        }
        let set_mode = GetProcAddress(lib, 135usize as *const u8);
        let flush = GetProcAddress(lib, 136usize as *const u8);
        if let (Some(set_mode), Some(flush)) = (set_mode, flush) {
            // PreferredAppMode::AllowDark = 1 (follows the system setting).
            let set_mode: unsafe extern "system" fn(i32) -> i32 = std::mem::transmute(set_mode);
            let flush: unsafe extern "system" fn() = std::mem::transmute(flush);
            set_mode(1);
            flush();
        }
    });
}

unsafe fn show_menu(hwnd: HWND) {
    // Fold the ring the updater has since resolved back into the config, so the
    // readout and the launch telemetry name the right one after a restart —
    // under `RingPref::Auto` the effective ring is only known once a check has
    // run, and that happens on a worker thread that owns no config.
    let resolved_ring = update::effective_ring();
    let (paused, fade, mode, source, delay, summary_on_boot, ring_pref, telemetry_on) = {
        let mut u = ui().lock().unwrap();
        if u.cfg.channel != resolved_ring {
            u.cfg.channel = resolved_ring;
            u.cfg.save();
        }
        (
            u.cfg.paused,
            u.cfg.fade,
            u.cfg.mode,
            u.cfg.wallpaper_source,
            u.cfg.screensaver_after_min,
            u.cfg.summary_on_boot,
            u.cfg.channel_pref,
            u.cfg.telemetry,
        )
    };
    let autostart = util::autostart_enabled();
    let chk = |on: bool| MF_STRING | if on { MF_CHECKED } else { 0 };

    // ---- Mode submenu ----
    let mode_menu = CreatePopupMenu();
    let l_mode_wp = util::wide(&t("Desktop-Hintergrund", "Desktop background"));
    let l_mode_ss = util::wide(&t("Bildschirmschoner", "Screensaver"));
    let l_mode_both = util::wide(&t("Beides", "Both"));
    AppendMenuW(mode_menu, chk(mode == Mode::Wallpaper), ID_MODE_WALLPAPER, l_mode_wp.as_ptr());
    AppendMenuW(mode_menu, chk(mode == Mode::Screensaver), ID_MODE_SCREENSAVER, l_mode_ss.as_ptr());
    AppendMenuW(mode_menu, chk(mode == Mode::Both), ID_MODE_BOTH, l_mode_both.as_ptr());

    // ---- Screensaver delay submenu ----
    let delay_menu = CreatePopupMenu();
    let delays: [(u32, usize); 5] =
        [(5, ID_DELAY_5), (10, ID_DELAY_10), (15, ID_DELAY_15), (30, ID_DELAY_30), (60, ID_DELAY_60)];
    let delay_labels: Vec<Vec<u16>> = delays
        .iter()
        .map(|(m, _)| util::wide(&t(&format!("{m} Min."), &format!("{m} min"))))
        .collect();
    for (i, (m, id)) in delays.iter().enumerate() {
        AppendMenuW(delay_menu, chk(*m == delay), *id, delay_labels[i].as_ptr());
    }

    // ---- Update-ring submenu ----
    //
    // Only shown to an account that reaches a ring above stable (collaborator,
    // admin): signed out or as a viewer every answer would be "stable", so there
    // is nothing to pick. "Automatisch" is first and is the
    // default: it follows the highest ring the account's role grants, re-resolved
    // on every check. The three pinned rings follow, widest first, each GREYED
    // when the last check showed this account cannot reach it — visible rather
    // than hidden, so the ring exists as a fact the user can see and understand
    // ("Alpha is a thing, my account just isn't in it") instead of a capability
    // that silently differs between machines. Until a check has succeeded the
    // reach is unknown and all three stay enabled: greying on a guess could hide
    // the very entry that fixes a wrong ring.
    let ring_menu = CreatePopupMenu();
    let l_ring_auto = util::wide(&t(
        "Automatisch (höchster verfügbarer)",
        "Automatic (highest available)",
    ));
    AppendMenuW(ring_menu, chk(ring_pref.is_auto()), ID_RING_AUTO, l_ring_auto.as_ptr());
    AppendMenuW(ring_menu, MF_SEPARATOR, 0, std::ptr::null());
    let rings: [(Channel, usize); 3] = [
        (Channel::Alpha, ID_RING_ALPHA),
        (Channel::Beta, ID_RING_BETA),
        (Channel::Stable, ID_RING_STABLE),
    ];
    let ring_labels: Vec<Vec<u16>> = rings
        .iter()
        .map(|(c, _)| {
            let name = c.as_str();
            if update::ring_is_available(*c) {
                util::wide(name)
            } else {
                util::wide(&t(
                    &format!("{name} · für dieses Konto nicht freigegeben"),
                    &format!("{name} · not enabled for this account"),
                ))
            }
        })
        .collect();
    for (i, (c, id)) in rings.iter().enumerate() {
        let picked = ring_pref == RingPref::Pinned(*c);
        let flags = chk(picked) | if update::ring_is_available(*c) { 0 } else { MF_GRAYED };
        AppendMenuW(ring_menu, flags, *id, ring_labels[i].as_ptr());
    }
    let l_ring = util::wide(&update::ring_menu_label());

    // ---- Account submenu ----
    //
    // The surface the tray was missing entirely. Sign-in used to be reachable
    // ONLY by clicking the version readout, and that entry is greyed whenever
    // the app is up to date — so a signed-out install on the current build had
    // no way to say who it is, and therefore no way to be offered anything
    // above the anonymous ring. Signed in, the same submenu names the account
    // and offers the way back out.
    let account_menu = CreatePopupMenu();
    let l_auto = util::wide(&t("Mit Windows starten", "Start with Windows"));
    let l_telemetry =
        util::wide(&t("Anonyme Diagnose senden", "Send anonymous diagnostics"));
    let signed_in_as = session::stored_email();
    let signed_in = signed_in_as.is_some();
    let l_account_who = util::wide(&match signed_in_as.as_deref() {
        Some(email) if !email.is_empty() => {
            t(&format!("Angemeldet als {email}"), &format!("Signed in as {email}"))
        }
        Some(_) => t("Angemeldet", "Signed in"),
        None => t("Nicht angemeldet", "Not signed in"),
    });
    let l_account_action = util::wide(&if signed_in {
        t("Abmelden", "Sign out")
    } else {
        t("Anmelden…", "Sign in…")
    });
    AppendMenuW(account_menu, MF_STRING | MF_GRAYED, 0, l_account_who.as_ptr());
    AppendMenuW(account_menu, MF_SEPARATOR, 0, std::ptr::null());
    AppendMenuW(
        account_menu,
        MF_STRING,
        if signed_in { ID_ACCOUNT_SIGNOUT } else { ID_ACCOUNT_SIGNIN },
        l_account_action.as_ptr(),
    );
    // App-level preferences live under the account entry: they belong to this
    // install/user, not to the gallery.
    AppendMenuW(account_menu, MF_SEPARATOR, 0, std::ptr::null());
    AppendMenuW(account_menu, chk(autostart), ID_AUTOSTART, l_auto.as_ptr());
    // Telemetry opt-OUT (ticked by default), same contract as the data-uploader.
    AppendMenuW(account_menu, chk(telemetry_on), ID_TELEMETRY, l_telemetry.as_ptr());
    let l_account = util::wide(&t("Konto", "Account"));

    // ---- Image-selection submenu ----
    //
    // "Meine Favoriten" stays pickable while signed out — it is a preference,
    // not a capability, and the rotation falls back to the full gallery with a
    // log line until a session exists. Greying it would hide the feature from
    // exactly the people who have not connected their account yet.
    let source_menu = CreatePopupMenu();
    let l_src_all = util::wide(&t("Alle Bilder", "All images"));
    let l_src_top = util::wide(&t(
        &format!("Top {} der Community", util::TOP_LIMIT),
        &format!("Community Top {}", util::TOP_LIMIT),
    ));
    let l_src_mine = util::wide(&if signed_in {
        t("Nur meine Favoriten", "Only my upvotes")
    } else {
        t("Nur meine Favoriten (Anmeldung nötig)", "Only my upvotes (sign-in needed)")
    });
    AppendMenuW(source_menu, chk(source == WallpaperSource::All), ID_SOURCE_ALL, l_src_all.as_ptr());
    AppendMenuW(source_menu, chk(source == WallpaperSource::Top), ID_SOURCE_TOP, l_src_top.as_ptr());
    AppendMenuW(
        source_menu,
        chk(source == WallpaperSource::Mine),
        ID_SOURCE_MINE,
        l_src_mine.as_ptr(),
    );
    // The earned constellations ride along as a nested submenu: they are a
    // "which images" choice too, max the last seven patches.
    let (verse_menu, _verse_labels) = constellations::build_menu(signed_in);
    let l_verse = util::wide(&t("Meine Sternbilder", "My constellations"));
    AppendMenuW(source_menu, MF_SEPARATOR, 0, std::ptr::null());
    AppendMenuW(source_menu, MF_POPUP, verse_menu as usize, l_verse.as_ptr());
    let l_source = util::wide(&t("Bildauswahl", "Image selection"));

    let l_next = util::wide(&t("Nächstes Wallpaper", "Next wallpaper"));
    let (pause_de, pause_en) = pause_label(paused);
    let l_pause = util::wide(&t(pause_de, pause_en));
    let l_mode = util::wide(&t("Modus", "Mode"));
    let l_delay = util::wide(&t("Bildschirmschoner-Verzögerung", "Screensaver delay"));
    let l_fade = util::wide(&t("Übergangseffekt", "Fade transition"));
    let l_summary_boot = util::wide(&t("Verse-News beim Start", "Weekly Verse News on start"));
    let l_summary_now =
        util::wide(&t("Verse-News-Zusammenfassung jetzt zeigen", "Show Verse News summary now"));
    let l_star = util::wide(&t("Starscape Fan-made – Website öffnen", "Starscape fan-made – open website"));
    let l_quit = util::wide(&t("Beenden", "Quit"));
    let l_display = util::wide(&t("Darstellung", "Presentation"));

    // ---- Presentation submenu ----
    //
    // Everything about HOW the imagery is shown, folded out of the top level:
    // mode, screensaver delay, crossfade and the weekly Verse-News summary.
    // Five entries, which is the cap — anything further belongs one level
    // deeper, not appended here.
    let display_menu = CreatePopupMenu();
    AppendMenuW(display_menu, MF_POPUP, mode_menu as usize, l_mode.as_ptr());
    AppendMenuW(display_menu, MF_POPUP, delay_menu as usize, l_delay.as_ptr());
    AppendMenuW(display_menu, chk(fade), ID_FADE, l_fade.as_ptr());
    AppendMenuW(display_menu, chk(summary_on_boot), ID_SUMMARY_ON_BOOT, l_summary_boot.as_ptr());
    AppendMenuW(display_menu, MF_STRING, ID_SUMMARY_NOW, l_summary_now.as_ptr());

    // Version readout, always first: "aktuell" when we are, "Update verfügbar"
    // only when there really is one. Greyed unless clicking it does something —
    // the tray menu is the updater's ONLY surface, no balloons, no toasts.
    let l_update = util::wide(&update::tray_label());
    let update_flags = MF_STRING | if update::is_actionable() { 0 } else { MF_GRAYED };

    // Three sections, at most five entries each — the whole menu has to be
    // readable at a glance, and a flat thirteen-entry list was not. Everything
    // that dropped out of the top level lives one level down, grouped by the
    // question it answers: WHO am I (account), WHAT is shown (image selection),
    // HOW it is shown (presentation).
    //
    //   1 · status   — version readout, update ring, account
    //   2 · gallery  — next, pause, which images, how they are presented
    //   3 · app      — fan-made website, quit
    let menu = CreatePopupMenu();
    // Same frame as the Data Uploader's tray menu: a greyed app-name header,
    // a separator, then the status block.
    let l_header = util::wide(APP_NAME);
    AppendMenuW(menu, MF_STRING | MF_GRAYED, 0, l_header.as_ptr());
    AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
    AppendMenuW(menu, update_flags, ID_UPDATE, l_update.as_ptr());
    // Directly under the readout it explains: "Aktuell · v0.6.0 · Alpha" is only
    // half an answer without "and Alpha is what I follow, automatically".
    if update::ring_menu_visible(signed_in, resolved_ring) {
        AppendMenuW(menu, MF_POPUP, ring_menu as usize, l_ring.as_ptr());
    } else {
        // Never attached, so DestroyMenu(menu) below would not reach it.
        DestroyMenu(ring_menu);
    }
    // …and the ring only makes sense next to the account it is resolved for.
    AppendMenuW(menu, MF_POPUP, account_menu as usize, l_account.as_ptr());
    AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
    AppendMenuW(menu, MF_STRING, ID_NEXT, l_next.as_ptr());
    AppendMenuW(menu, MF_STRING, ID_PAUSE, l_pause.as_ptr());
    AppendMenuW(menu, MF_POPUP, source_menu as usize, l_source.as_ptr());
    AppendMenuW(menu, MF_POPUP, display_menu as usize, l_display.as_ptr());
    AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
    AppendMenuW(menu, MF_STRING, ID_STARSCAPE, l_star.as_ptr());
    AppendMenuW(menu, MF_STRING, ID_QUIT, l_quit.as_ptr());

    allow_dark_menus();
    let mut pt: POINT = std::mem::zeroed();
    GetCursorPos(&mut pt);
    SetForegroundWindow(hwnd); // required so the menu closes on click-away
    // Guard the modal loop: it dispatches to this window, so anything that would
    // destroy the window (WM_UPDATE_RESTART) must stand down until we are out.
    MENU_OPEN.store(true, Ordering::SeqCst);
    let cmd = TrackPopupMenu(
        menu,
        TPM_RIGHTBUTTON | TPM_RETURNCMD | TPM_NONOTIFY,
        pt.x,
        pt.y,
        0,
        hwnd,
        std::ptr::null(),
    );
    MENU_OPEN.store(false, Ordering::SeqCst);
    // DestroyMenu recursively destroys attached popup submenus too.
    DestroyMenu(menu);
    PostMessageW(hwnd, 0 /* WM_NULL */, 0, 0);

    match cmd as usize {
        ID_NEXT => apply_next_by_user(),
        ID_PAUSE => toggle(|c| c.paused = !c.paused),
        ID_FADE => toggle(|c| c.fade = !c.fade),
        ID_AUTOSTART => {
            util::set_autostart(!autostart);
        }
        ID_MODE_WALLPAPER => toggle(|c| c.mode = Mode::Wallpaper),
        ID_MODE_SCREENSAVER => toggle(|c| c.mode = Mode::Screensaver),
        ID_MODE_BOTH => toggle(|c| c.mode = Mode::Both),
        ID_DELAY_5 => toggle(|c| c.screensaver_after_min = 5),
        ID_DELAY_10 => toggle(|c| c.screensaver_after_min = 10),
        ID_DELAY_15 => toggle(|c| c.screensaver_after_min = 15),
        ID_DELAY_30 => toggle(|c| c.screensaver_after_min = 30),
        ID_DELAY_60 => toggle(|c| c.screensaver_after_min = 60),
        ID_SUMMARY_ON_BOOT => toggle(|c| c.summary_on_boot = !c.summary_on_boot),
        ID_TELEMETRY => {
            toggle(|c| c.telemetry = !c.telemetry);
            // Also apply it to the LIVE reporter, not just the persisted config:
            // switching it off drops anything already recorded, on the spot.
            telemetry::set_enabled(!telemetry_on);
            log::line(&format!("telemetry: user set enabled={}", !telemetry_on));
        }
        ID_SUMMARY_NOW => {
            log::line("summary: on-demand fetch requested from tray");
            spawn_summary_fetch(hwnd as isize, false);
        }
        ID_UPDATE => {
            // Interactive cycle: may open the website sign-in when the ring we
            // follow is above the anonymous tier, then install straight away.
            log::line("update: tray entry clicked");
            let hwnd_isize = hwnd as isize;
            std::thread::spawn(move || run_update_cycle(hwnd_isize, true));
        }
        ID_SOURCE_ALL => pick_source(WallpaperSource::All),
        ID_SOURCE_TOP => pick_source(WallpaperSource::Top),
        ID_SOURCE_MINE => pick_source(WallpaperSource::Mine),
        ID_ACCOUNT_SIGNIN => {
            log::line("auth: sign-in requested from the tray");
            let hwnd_isize = hwnd as isize;
            std::thread::spawn(move || sign_in(hwnd_isize));
        }
        ID_ACCOUNT_SIGNOUT => {
            session::Session::clear();
            // The ceiling and the verdict were both learned as the account that
            // just left; keeping them would grey rings for whoever signs in next.
            update::forget_entitlement();
            // "Only my upvotes" no longer has an account to resolve against.
            bump_source_epoch();
            // Nor do the earned constellations.
            constellations::on_sign_out();
            log::line("auth: signed out from the tray");
            let hwnd_isize = hwnd as isize;
            std::thread::spawn(move || run_update_cycle(hwnd_isize, false));
        }
        ID_RING_AUTO => pick_ring(hwnd, RingPref::Auto),
        ID_RING_ALPHA => pick_ring(hwnd, RingPref::Pinned(Channel::Alpha)),
        ID_RING_BETA => pick_ring(hwnd, RingPref::Pinned(Channel::Beta)),
        ID_RING_STABLE => pick_ring(hwnd, RingPref::Pinned(Channel::Stable)),
        ID_STARSCAPE => util::open_url(STARSCAPE_URL),
        ID_QUIT => {
            live::stop();
            DestroyWindow(hwnd);
            return;
        }
        other => {
            constellations::handle_command(hwnd as isize, other);
        }
    }

    // An update finished installing while this menu was up (the common case on
    // the interactive path: click → sign in → menu opens → download completes).
    // The restart was postponed rather than dropped — run it now that the modal
    // loop is gone.
    if RESTART_PENDING.swap(false, Ordering::SeqCst) {
        PostMessageW(hwnd, WM_UPDATE_RESTART, 0, 0);
    }
}

/// Tray label of the pause entry: the ACTION it performs, so "Pausieren" while
/// the rotation runs and "Fortsetzen" while it is paused. Returns (de, en).
fn pause_label(paused: bool) -> (&'static str, &'static str) {
    if paused {
        ("Fortsetzen", "Resume")
    } else {
        ("Pausieren", "Pause")
    }
}

fn toggle(f: impl FnOnce(&mut Config)) {
    let mut u = ui().lock().unwrap();
    f(&mut u.cfg);
    u.cfg.save();
}

/// Run the website sign-in from the tray's account entry, then re-resolve
/// everything that depends on WHO is asking.
///
/// Runs on a worker thread ([`auth::run_oauth_flow`] blocks for up to five
/// minutes waiting on the browser). The follow-up check is deliberately NOT
/// interactive: a browser was just opened, and a second one would be absurd.
fn sign_in(hwnd_isize: isize) {
    let Some(session) = auth::run_oauth_flow() else {
        log::line("auth: tray sign-in did not complete");
        return;
    };
    session.save();
    // Whatever the previous (or anonymous) checks concluded about the reachable
    // rings belonged to somebody else. Re-ask as the account that just signed in.
    update::forget_entitlement();
    unsafe {
        PostMessageW(hwnd_isize as *mut c_void, WM_UPDATE_FOREGROUND, 0, 0);
    }
    run_update_cycle(hwnd_isize, false);
    // "Only my upvotes" has an answer now that it did not have signed out.
    bump_source_epoch();
    // So does "Meine Sternbilder".
    constellations::refresh_now(hwnd_isize);
}

/// Apply an image-selection choice from the tray: persist it and make the
/// prefetch thread act on it now rather than at the end of its current cycle.
/// A no-op pick (the same source again) does not disturb a running rotation.
fn pick_source(source: WallpaperSource) {
    let current = ui().lock().unwrap().cfg.wallpaper_source;
    if current == source {
        return;
    }
    toggle(|c| c.wallpaper_source = source);
    log::line(&format!("gallery: image selection set to {}", source.as_str()));
    bump_source_epoch();
}

/// Apply an update-ring choice from the tray: persist it, hand it to the
/// updater, and re-check right away.
///
/// The re-check is INTERACTIVE on purpose. Picking a ring above the anonymous
/// tier is the one moment where a browser sign-in is clearly what the user just
/// asked for; leaving it to the silent poll would answer a deliberate click with
/// up to six hours of nothing. A no-op pick (same ring again) is skipped so the
/// menu does not fire a network round trip for a mis-click.
fn pick_ring(hwnd: HWND, pref: RingPref) {
    // Bound to a `let` so the guard is provably released before `toggle` takes
    // the same lock again — a temporary living to the end of the `if` statement
    // would self-deadlock the UI thread.
    let current = ui().lock().unwrap().cfg.channel_pref;
    if current == pref {
        return;
    }
    toggle(|c| c.channel_pref = pref);
    update::set_preference(pref);
    let hwnd_isize = hwnd as isize;
    std::thread::spawn(move || run_update_cycle(hwnd_isize, true));
}

/// Resolve the wallpaper list for the configured image selection; `None` when
/// there is nothing better than what `have_list` says is already running.
///
/// Both narrowed selections fall back to the full gallery instead of leaving
/// the desktop with nothing to rotate. "My upvotes" is legitimately empty —
/// signed out, or simply before the first thumbs-up — and an empty rotation is
/// indistinguishable from a broken app, so it degrades to everything and says
/// so in the log rather than showing nothing at all. A request that failed is
/// not an answer: that fallback is short-lived (see `rotation`).
fn fetch_listing(have_list: bool) -> Option<rotation::Listing> {
    let source = ui().lock().unwrap().cfg.wallpaper_source;
    let selection = match source {
        // The plain gallery has nothing to fall back FROM.
        WallpaperSource::All => {
            return rotation::decide(net::fetch_wallpaper_urls(), have_list, || None)
        }
        WallpaperSource::Top => net::fetch_top_wallpaper_urls(util::TOP_LIMIT),
        WallpaperSource::Mine => match session::ensure_access_token() {
            Some(token) => net::fetch_voted_wallpaper_urls(&token),
            // Still a stored session: the sign-in server was unreachable.
            None if session::Session::load().is_some() => None,
            None => {
                log::line("gallery: 'my upvotes' needs a signed-in account (tray → Account)");
                Some(Vec::new())
            }
        },
    };
    let name = source.as_str();
    match &selection {
        Some(urls) if !urls.is_empty() => {
            log::line(&format!("gallery: {} image(s) for selection '{name}'", urls.len()));
        }
        Some(_) => log::line(&format!(
            "gallery: selection '{name}' resolved to nothing — showing the full gallery instead"
        )),
        None => log::line(&format!(
            "gallery: selection '{name}' could not be fetched — {}, retrying soon",
            if have_list { "keeping the current list" } else { "showing the full gallery" }
        )),
    }
    rotation::decide(selection, have_list, net::fetch_wallpaper_urls)
}

/// Background: fetch the list, keep ~3 images ready on disk, and ask for the list
/// again every few hours so new wallpapers show up without a restart.
fn prefetch_loop(hwnd_isize: isize, q: Arc<Mutex<VecDeque<PathBuf>>>) {
    let cache = util::cache_dir();
    let mut urls: Vec<String> = Vec::new();
    let mut kind = rotation::Kind::Selected;
    let mut next_fetch = Instant::now();
    let mut idx: usize = 0;
    let mut counter: u64 = 0;
    let mut warned_empty = false;
    let mut epoch = SOURCE_EPOCH.load(Ordering::SeqCst);
    // Set when a new selection is picked, cleared by the first image that lands:
    // that one image is applied straight away so the choice is visible at once.
    let mut switch_when_ready = false;

    loop {
        let live = SOURCE_EPOCH.load(Ordering::SeqCst);
        if live != epoch {
            epoch = live;
            urls.clear();
            idx = 0;
            warned_empty = false;
            switch_when_ready = true;
            // Drop what is queued from the previous selection — those images
            // are exactly what the user just asked NOT to see. The files stay
            // in the cache: one of them may be the wallpaper Windows currently
            // has open, and pruning takes care of them as new ones arrive.
            q.lock().unwrap().clear();
            log::line("prefetch: image selection changed — rebuilding the queue");
        }

        if urls.is_empty() || Instant::now() >= next_fetch {
            match fetch_listing(!urls.is_empty()) {
                Some(new) => {
                    next_fetch = Instant::now() + new.next;
                    if new.kind == kind {
                        urls = rotation::merge(&urls, idx, new.urls);
                    } else {
                        if new.kind == rotation::Kind::Selected {
                            // The selection answers again: what waits in the
                            // queue is the stand-in, not what the user picked.
                            q.lock().unwrap().clear();
                        }
                        urls = new.urls;
                        kind = new.kind;
                    }
                    idx = 0;
                }
                None => next_fetch = Instant::now() + rotation::RETRY,
            }
            if urls.is_empty() {
                if !warned_empty {
                    log::line("prefetch: wallpaper list empty/unreachable — retrying every 15s");
                    warned_empty = true;
                }
                std::thread::sleep(std::time::Duration::from_secs(15));
                continue;
            }
            warned_empty = false;
        }

        let ready = q.lock().unwrap().len();
        if ready < 3 {
            let url = urls[idx % urls.len()].clone();
            idx += 1;
            let ext = if url.to_lowercase().ends_with(".png") { "png" } else { "jpg" };
            let dest = cache.join(format!("wp_{counter}.{ext}"));
            counter += 1;
            // Skip sources under 1/5 of the primary monitor's pixel count — they
            // look soft/upscaled when cover-fit to the desktop. Read per download
            // so a resolution change is picked up; 0 (metrics failed) disables it.
            let min_pixels = unsafe {
                let cx = GetSystemMetrics(SM_CXSCREEN).max(0) as u64;
                let cy = GetSystemMetrics(SM_CYSCREEN).max(0) as u64;
                (cx * cy) / 5
            };
            if net::download_image(&url, &dest, min_pixels) {
                q.lock().unwrap().push_back(dest);
                // `wparam` = 1 exactly once per selection change, so the UI
                // thread applies that first image instead of queueing it.
                let fresh_selection = usize::from(switch_when_ready);
                switch_when_ready = false;
                unsafe {
                    PostMessageW(hwnd_isize as *mut c_void, WM_IMG_READY, fresh_selection, 0);
                }
                prune_cache(&cache, 8);
            } else {
                std::thread::sleep(std::time::Duration::from_secs(2));
            }
        } else {
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
    }
}

/// Keep only the newest `keep` files in the cache dir.
fn prune_cache(dir: &std::path::Path, keep: usize) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            Some((m.modified().ok()?, e.path()))
        })
        .collect();
    if files.len() <= keep {
        return;
    }
    files.sort_by_key(|(t, _)| *t);
    for (_, p) in files.iter().take(files.len() - keep) {
        let _ = std::fs::remove_file(p);
    }
}

#[cfg(test)]
mod tray_label_tests {
    use super::pause_label;

    #[test]
    fn pause_entry_names_the_action_not_the_state() {
        assert_eq!(pause_label(false), ("Pausieren", "Pause"));
        assert_eq!(pause_label(true), ("Fortsetzen", "Resume"));
    }
}
