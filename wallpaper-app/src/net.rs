//! Minimal HTTPS via WinHTTP (native TLS, no crates). Jobs:
//!   1. fetch the Starscape wallpaper list (Supabase PostgREST, publishable key)
//!   2. download an original-resolution image from the RSI media CDN
//!   3. talk to the update feed / auth API (GET + POST, see [`https_text`])
//!   4. download the update binary from the public binaries mirror
//! Everything is best-effort: any failure returns None and the caller retries.

use std::ffi::c_void;
use std::path::Path;

use windows_sys::Win32::Networking::WinHttp::{
    WinHttpAddRequestHeaders, WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
    WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
    WinHttpSendRequest, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_ADDREQ_FLAG_ADD,
    WINHTTP_FLAG_SECURE, WINHTTP_QUERY_CONTENT_LENGTH, WINHTTP_QUERY_FLAG_NUMBER,
    WINHTTP_QUERY_STATUS_CODE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};

use crate::log;
use crate::util::wide;

// Supabase project (publishable key — the same one shipped in the web bundle;
// public read of `verse_wallpapers` is allowed by RLS). No secret here.
const SUPA_HOST: &str = "hcnqhvzlavdycidqyaai.supabase.co";
const SUPA_KEY: &str = "sb_publishable_ZWbS9qWheOQB0s77mlWLvw_wEcmTVDQ";

/// The gallery list, variant-aware.
///
/// RSI publishes one artwork in several crops — a 21:9 hero, a 16:9 version, a
/// HUD-framed banner — each under its own CDN id, so they are separate rows
/// that look identical on screen and the tray cycled the same picture two or
/// three times in a row. fetch-verse-news groups them and marks one `primary`
/// per artwork plus, for genuinely different shapes, `ratio` alternatives
/// (`variant-signature.ts`, migration 20260903170000).
///
/// `duplicate` rows — same shape, fewer pixels — are excluded server-side
/// because nothing ever wants them. `ratio` rows are deliberately FETCHED: this
/// client is the one that picks per group, and on an ultrawide the 21:9 cut is
/// the better wallpaper even when the 16:9 one carries more pixels. See
/// [`collapse_variant_groups`].
///
/// Nothing is hidden until the grouper has actually run: `variant_role`
/// defaults to `single` for every row, and every `single` row is its own group.
/// The columns must exist though — if migration 20260903170000 has not been
/// applied yet PostgREST answers 400, which is why [`fetch_wallpaper_urls`]
/// retries [`LIST_PATH_LEGACY`] instead of falling back to the bundled image.
const LIST_PATH: &str = "/rest/v1/verse_wallpapers\
?select=source_url,variant_group,width,height\
&variant_role=in.(single,primary,ratio)&order=published_at.desc.nullslast&limit=96";

/// The pre-variant list, kept ONLY as the deploy-order fallback above. Bundle
/// and migration ship separately, so a build can be live for minutes against a
/// schema that has no `variant_role`; an unfiltered list is a mildly redundant
/// gallery, which beats no gallery.
const LIST_PATH_LEGACY: &str =
    "/rest/v1/verse_wallpapers?select=source_url&order=published_at.desc.nullslast&limit=48";

/// How many wallpapers the tray cycles. [`LIST_PATH`] over-fetches (a group of
/// three rows collapses to one url), so the collapse truncates to this.
const LIST_WALLPAPERS: usize = 48;

/// The community ranking behind the website's "Top 7" toggle. A SECURITY
/// DEFINER RPC (`starscape_top_wallpapers`) that aggregates the self-read-only
/// `wallpaper_votes` table — anon may execute it, and it never returns a voter.
/// Ranking lives in SQL so the tray and the web gallery show the same images.
const TOP_PATH: &str = "/rest/v1/rpc/starscape_top_wallpapers";

/// The caller's OWN upvotes, joined to the gallery through the `image_id`
/// foreign key (PostgREST resource embedding). `wallpaper_votes` is self-read
/// only, so this needs a real user JWT — the publishable key alone gets a 401,
/// which is the correct answer, not an error to work around.
const VOTED_PATH: &str =
    "/rest/v1/wallpaper_votes?select=verse_wallpapers(source_url)&order=created_at.desc&limit=60";

const MEDIA_HOST: &str = "media.robertsspaceindustries.com";
const RSI_REFERER: &str = "https://robertsspaceindustries.com/";

/// The Supabase project host, reused by the updater and the session refresh.
pub const API_HOST: &str = SUPA_HOST;
/// The publishable (anon) key — the same one the web bundle ships. RLS still
/// governs access, so this is not a secret.
pub const API_KEY: &str = SUPA_KEY;

/// The ONLY prefix an update binary may be requested from.
///
/// A bare host allowlist would not pin anything: `github.com` hosts release
/// assets for every account on the platform, so `https://github.com/<anyone>/
/// <repo>/releases/download/…` would have passed. The owner and repository are
/// therefore part of the pin, and it is matched as a literal prefix of the whole
/// URL rather than as a parsed host.
///
/// GitHub answers with a 302 into its object store; WinHTTP follows that itself
/// and its default redirect policy refuses an https→http downgrade. The redirect
/// target is deliberately NOT pinned — the downloaded bytes are hash-checked
/// against the catalog before installation regardless of where it landed, so it
/// is not a trusted input.
const BINARY_URL_PREFIX: &str =
    "https://github.com/StarOrga/Verse-Companion-Binaries/releases/download/";

/// Upper bound for an update download. Starscape is ~0.3 MB; 32 MB is a wide
/// margin that still refuses a runaway response.
const MAX_BINARY_BYTES: usize = 32 * 1024 * 1024;

/// A fully-received HTTP response. `content_length` is the server-advertised
/// body size when present (used to detect a short/truncated read).
struct Response {
    status: u16,
    content_length: Option<u64>,
    body: Vec<u8>,
}

/// GET `https://{host}{path}` with optional extra headers. Returns `None` on any
/// transport failure OR a mid-stream read failure — a partial body is never
/// handed back, because that is exactly how a corrupt "krisselig" wallpaper used
/// to slip through.
fn https_get(host: &str, path: &str, headers: &[String]) -> Option<Response> {
    https_request("GET", host, path, headers, None)
}

/// GET/POST `https://{host}{path}`. `body` is sent verbatim (the caller supplies
/// its own `Content-Type` header). Same all-or-nothing contract as [`https_get`].
fn https_request(
    method: &str,
    host: &str,
    path: &str,
    headers: &[String],
    body: Option<&[u8]>,
) -> Option<Response> {
    unsafe {
        let agent = wide(&format!("StarscapeWallpaper/{}", env!("CARGO_PKG_VERSION")));
        let session = WinHttpOpen(
            agent.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        );
        if session.is_null() {
            return None;
        }
        let host_w = wide(host);
        let connect = WinHttpConnect(session, host_w.as_ptr(), 443, 0);
        if connect.is_null() {
            WinHttpCloseHandle(session);
            return None;
        }
        let verb = wide(method);
        let path_w = wide(path);
        let request = WinHttpOpenRequest(
            connect,
            verb.as_ptr(),
            path_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        );
        if request.is_null() {
            WinHttpCloseHandle(connect);
            WinHttpCloseHandle(session);
            return None;
        }

        for h in headers {
            let hw = wide(h);
            WinHttpAddRequestHeaders(
                request,
                hw.as_ptr(),
                u32::MAX, // -1 → header is NUL-terminated
                WINHTTP_ADDREQ_FLAG_ADD,
            );
        }

        let (body_ptr, body_len) = match body {
            Some(b) if !b.is_empty() => (b.as_ptr() as *const c_void, b.len() as u32),
            _ => (std::ptr::null(), 0u32),
        };
        // dwTotalLength == dwOptionalLength → WinHTTP emits Content-Length itself.
        let ok = WinHttpSendRequest(request, std::ptr::null(), 0, body_ptr, body_len, body_len, 0)
            != 0
            && WinHttpReceiveResponse(request, std::ptr::null_mut()) != 0;

        let result = if ok {
            let status = query_status(request);
            let content_length = query_content_length(request);
            // A `None` here means a read error mid-stream — treat the whole
            // request as failed rather than returning a truncated body.
            read_body(request).map(|body| Response { status, content_length, body })
        } else {
            None
        };

        WinHttpCloseHandle(request);
        WinHttpCloseHandle(connect);
        WinHttpCloseHandle(session);
        result
    }
}

unsafe fn query_status(request: *mut c_void) -> u16 {
    let mut code: u32 = 0;
    let mut size = std::mem::size_of::<u32>() as u32;
    let ok = WinHttpQueryHeaders(
        request,
        WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
        std::ptr::null(),
        &mut code as *mut u32 as *mut c_void,
        &mut size,
        std::ptr::null_mut(),
    );
    if ok != 0 {
        code as u16
    } else {
        0
    }
}

/// Server-advertised `Content-Length`, if present and numeric. Used only as a
/// truncation check — chunked responses (no length) fall back to the format
/// completeness check in [`download_image`].
unsafe fn query_content_length(request: *mut c_void) -> Option<u64> {
    let mut len: u32 = 0;
    let mut size = std::mem::size_of::<u32>() as u32;
    let ok = WinHttpQueryHeaders(
        request,
        WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER,
        std::ptr::null(),
        &mut len as *mut u32 as *mut c_void,
        &mut size,
        std::ptr::null_mut(),
    );
    if ok != 0 {
        Some(len as u64)
    } else {
        None
    }
}

/// Read the response body. Returns `None` if the stream fails part-way through,
/// so the caller can distinguish "complete" from "truncated".
///
/// One caveat, deliberately: the ~40 MB runaway guard below `break`s out and
/// therefore returns `Some` with a TRUNCATED body. Callers must not treat `Some`
/// as "the whole body" on its own — both current consumers cross-check the length
/// (`download_image` against `content_length`, `download_release_binary` against
/// `content_length` *and* the catalog's `size_bytes` *and* a SHA-256).
unsafe fn read_body(request: *mut c_void) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let mut avail: u32 = 0;
        if WinHttpQueryDataAvailable(request, &mut avail) == 0 {
            return None; // query failed mid-stream → not a clean EOF
        }
        if avail == 0 {
            break; // clean end of response
        }
        let mut chunk = vec![0u8; avail as usize];
        let mut read: u32 = 0;
        if WinHttpReadData(request, chunk.as_mut_ptr() as *mut c_void, avail, &mut read) == 0 {
            return None; // read failed mid-stream → truncated
        }
        if read == 0 {
            break;
        }
        chunk.truncate(read as usize);
        out.extend_from_slice(&chunk);
        // Guard against a runaway response (~40 MB is far above any wallpaper).
        if out.len() > 40 * 1024 * 1024 {
            break;
        }
    }
    Some(out)
}

/// Fetch the ordered list of original-resolution wallpaper URLs — one per
/// artwork, in the shape that fits THIS machine's screen.
pub fn fetch_wallpaper_urls() -> Option<Vec<String>> {
    let headers = vec![
        format!("apikey: {SUPA_KEY}"),
        format!("Authorization: Bearer {SUPA_KEY}"),
        "Accept: application/json".to_string(),
    ];
    if let Some(resp) = https_get(SUPA_HOST, LIST_PATH, &headers) {
        if resp.status == 200 {
            let rows = parse_variant_rows(&String::from_utf8_lossy(&resp.body));
            let (sw, sh) = primary_screen_size();
            return Some(collapse_variant_groups(&rows, sw, sh, LIST_WALLPAPERS));
        }
        // 400/404 is PostgREST refusing a column it does not have yet — the app
        // build and the migration ship on separate rails. Anything else (401,
        // 5xx, rate limit) is a real outage that the legacy path would hit too,
        // so it is not worth a second round trip.
        log::line(&format!("list: HTTP {} from Supabase", resp.status));
        if resp.status != 400 && resp.status != 404 {
            return None;
        }
        log::line("list: variant columns missing, falling back to the unfiltered list");
    }
    let Some(resp) = https_get(SUPA_HOST, LIST_PATH_LEGACY, &headers) else {
        return None;
    };
    if resp.status != 200 {
        log::line(&format!("list: HTTP {} from Supabase (legacy list)", resp.status));
        return None;
    }
    Some(parse_source_urls(&String::from_utf8_lossy(&resp.body)))
}

/// One row of [`LIST_PATH`], as far as the picker cares.
#[derive(Debug, Clone)]
struct VariantRow {
    source_url: String,
    /// `variant_group`, or the row's own url when the column is null — an
    /// ungrouped row is a group of one, which needs no special case anywhere.
    group: String,
    /// Artwork pixel size; `0` when the crawler could not read it. An unsized
    /// row has no shape, so it only ever wins a group that holds nothing else.
    width: u64,
    height: u64,
}

/// Scan the variant list without a JSON crate, in the same spirit as
/// [`parse_source_urls`]: split the array into its top-level objects, read the
/// four fields we need with the existing [`json_str`] / [`json_u64`] scanners —
/// per object, so a null field can never borrow the next row's value — and skip
/// anything malformed rather than failing the whole list.
fn parse_variant_rows(json: &str) -> Vec<VariantRow> {
    let mut out = Vec::new();
    for obj in json_objects(json) {
        let Some(source_url) = json_str(obj, "source_url") else { continue };
        if !source_url.starts_with("https://") {
            continue;
        }
        // A null `variant_group` means "not grouped": the row is a group of
        // one, keyed on itself, which needs no special case further down.
        let group = json_str(obj, "variant_group").unwrap_or_else(|| source_url.clone());
        out.push(VariantRow {
            source_url,
            group,
            width: json_u64(obj, "width").unwrap_or(0),
            height: json_u64(obj, "height").unwrap_or(0),
        });
    }
    out
}

/// Split a JSON array into its top-level object slices. Brace counting, with
/// string and escape awareness so a `{` inside a title cannot desynchronise it.
fn json_objects(json: &str) -> Vec<&str> {
    let bytes = json.as_bytes();
    let mut out = Vec::new();
    let mut depth = 0usize;
    let mut start = 0usize;
    let mut in_string = false;
    let mut escaped = false;
    for (i, &b) in bytes.iter().enumerate() {
        if in_string {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_string = false;
            }
            continue;
        }
        match b {
            b'"' => in_string = true,
            b'{' => {
                if depth == 0 {
                    start = i;
                }
                depth += 1;
            }
            b'}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 && i >= start {
                    out.push(&json[start..=i]);
                }
            }
            _ => {}
        }
    }
    out
}

/// Primary monitor size in pixels. `(0, 0)` if Windows will not say, which the
/// picker reads as "no preference".
fn primary_screen_size() -> (u32, u32) {
    unsafe {
        (
            GetSystemMetrics(SM_CXSCREEN).max(0) as u32,
            GetSystemMetrics(SM_CYSCREEN).max(0) as u32,
        )
    }
}

/// Collapse a variant-aware list to one url per artwork, choosing the crop that
/// suits `screen_w x screen_h`.
///
/// This is the client half of the maintainer's rule: the server keeps a 21:9
/// and a 16:9 cut of one render because both are worth having, and each machine
/// pulls "maximal eins" of them — the one whose SHAPE fits its monitor, with
/// pixel count as the tiebreak. Shape leads because a 21:9 wallpaper on a 16:9
/// screen is letterboxed or cropped no matter how many pixels it carries.
///
/// Group order is first-seen order, so the newest-first ordering the query
/// asked for survives, and an unknown screen size degrades to "most pixels" —
/// exactly the `primary` the server already picked.
fn collapse_variant_groups(
    rows: &[VariantRow],
    screen_w: u32,
    screen_h: u32,
    limit: usize,
) -> Vec<String> {
    let target = if screen_w > 0 && screen_h > 0 {
        screen_w as f64 / screen_h as f64
    } else {
        0.0
    };
    // Linear scan rather than a map: the list is at most a hundred rows and the
    // order of first appearance is part of the answer.
    let mut groups: Vec<(&str, &VariantRow)> = Vec::new();
    for row in rows {
        match groups.iter().position(|(g, _)| *g == row.group.as_str()) {
            Some(i) => {
                if fits_better(row, groups[i].1, target) {
                    groups[i].1 = row;
                }
            }
            None => groups.push((row.group.as_str(), row)),
        }
    }
    groups.into_iter().take(limit).map(|(_, r)| r.source_url.clone()).collect()
}

/// Is `candidate` a better wallpaper for a screen of aspect `target` than
/// `current`? `target <= 0` means "screen unknown": shape drops out and the
/// comparison is pixels alone.
fn fits_better(candidate: &VariantRow, current: &VariantRow, target: f64) -> bool {
    let (cs, ns) = (shape_distance(current, target), shape_distance(candidate, target));
    if (ns - cs).abs() > 1e-6 {
        return ns < cs;
    }
    pixels(candidate) > pixels(current)
}

/// Log distance between a row's aspect ratio and the screen's, so 21:9-on-16:9
/// and 16:9-on-21:9 are penalised alike. Infinite for a row of unknown size.
fn shape_distance(row: &VariantRow, target: f64) -> f64 {
    if target <= 0.0 {
        return 0.0;
    }
    if row.width == 0 || row.height == 0 {
        return f64::INFINITY;
    }
    ((row.width as f64 / row.height as f64) / target).ln().abs()
}

fn pixels(row: &VariantRow) -> u64 {
    row.width.saturating_mul(row.height)
}

/// Fetch the community-wide Top-N wallpapers (the same ranking the web
/// gallery's "Top 7" toggle shows). Readable signed out — the RPC is granted to
/// `anon` and publishes counts, never voters.
pub fn fetch_top_wallpaper_urls(limit: u32) -> Option<Vec<String>> {
    let headers = vec![
        format!("apikey: {SUPA_KEY}"),
        format!("Authorization: Bearer {SUPA_KEY}"),
        "Accept: application/json".to_string(),
        "Content-Type: application/json".to_string(),
    ];
    let body = format!("{{\"p_limit\":{limit}}}");
    let Some((status, text)) =
        https_text("POST", SUPA_HOST, TOP_PATH, &headers, Some(body.as_bytes()))
    else {
        log::line("list: top-wallpapers request failed");
        return None;
    };
    if status != 200 {
        log::line(&format!("list: HTTP {status} from starscape_top_wallpapers"));
        return None;
    }
    Some(parse_source_urls(&text))
}

/// Fetch the wallpapers this account upvoted, newest vote first.
///
/// `access_token` must be a real user JWT: the votes table is self-read only,
/// so this is the one gallery query that cannot be answered anonymously. An
/// empty list is a legitimate answer ("nothing upvoted yet") and `None` a request
/// that failed; the caller — not this function — decides what to show instead.
pub fn fetch_voted_wallpaper_urls(access_token: &str) -> Option<Vec<String>> {
    let headers = vec![
        format!("apikey: {SUPA_KEY}"),
        format!("Authorization: Bearer {access_token}"),
        "Accept: application/json".to_string(),
    ];
    let Some(resp) = https_get(SUPA_HOST, VOTED_PATH, &headers) else {
        log::line("list: own-votes request failed");
        return None;
    };
    if resp.status != 200 {
        log::line(&format!("list: HTTP {} from wallpaper_votes", resp.status));
        return None;
    }
    Some(parse_source_urls(&String::from_utf8_lossy(&resp.body)))
}

/// The endpoint returns `[{"source_url":"https://..."}, ...]`. Extract each value
/// with a tiny scan — no JSON crate for a payload this controlled.
fn parse_source_urls(json: &str) -> Vec<String> {
    let mut out = Vec::new();
    let key = "\"source_url\":\"";
    let mut rest = json;
    while let Some(i) = rest.find(key) {
        rest = &rest[i + key.len()..];
        if let Some(end) = rest.find('"') {
            let url = &rest[..end];
            if url.starts_with("https://") {
                out.push(url.to_string());
            }
            rest = &rest[end..];
        } else {
            break;
        }
    }
    out
}

/// Fetch the weekly Verse-News summary image (rendered server-side by the
/// `starscape-summary` edge function) and write it to `dest`. Unlike
/// [`download_image`] this targets the Supabase host directly (never the RSI
/// CDN allowlist in that function), reusing the same truncation/size guards.
pub fn fetch_summary_image(dest: &Path, w: u32, h: u32) -> bool {
    let path = format!("/functions/v1/starscape-summary?w={w}&h={h}");
    let headers = vec![
        format!("apikey: {SUPA_KEY}"),
        format!("Authorization: Bearer {SUPA_KEY}"),
    ];
    let Some(resp) = https_get(SUPA_HOST, &path, &headers) else {
        log::line("summary: request/read failed (truncated?)");
        return false;
    };
    if resp.status != 200 {
        log::line(&format!("summary: HTTP {} from starscape-summary", resp.status));
        return false;
    }
    if resp.body.len() < 5_000 {
        log::line(&format!("summary: implausibly small ({} bytes)", resp.body.len()));
        return false;
    }
    if !image_looks_complete(&resp.body) {
        log::line(&format!("summary: incomplete image data ({} bytes)", resp.body.len()));
        return false;
    }
    match std::fs::write(dest, &resp.body) {
        Ok(()) => true,
        Err(e) => {
            log::line(&format!("summary: write failed ({e}) for {}", dest.display()));
            false
        }
    }
}

/// Download an RSI-CDN image to `dest`. A valid Referer is what unlocks the CDN
/// for non-browser clients (mirrors the edge function). Returns true only for a
/// complete, well-formed image — a truncated download is rejected so it can
/// never be set as a corrupt wallpaper.
///
/// `min_pixels` is a lower bound on the image's total pixel count (width×height);
/// anything below it is a low-resolution source that would look soft/upscaled
/// when cover-fit onto the desktop, so it is skipped without being written to
/// disk. Pass `0` to disable the check. The size is read straight from the image
/// header (no full decode), and unrecognised formats are kept (never wrongly
/// dropped). A too-small image can only be detected after its bytes arrive — the
/// wallpaper list carries no dimensions — but rejecting it here still avoids the
/// disk write, the GDI+ decode and the wallpaper switch for that image.
pub fn download_image(url: &str, dest: &Path, min_pixels: u64) -> bool {
    let Some((host, path)) = split_url(url) else {
        log::line(&format!("download: unparseable url {url}"));
        return false;
    };
    // Only the RSI media CDN is expected; refuse anything else.
    if host != MEDIA_HOST {
        log::line(&format!("download: refused non-CDN host {host}"));
        return false;
    }
    let headers = vec![format!("Referer: {RSI_REFERER}")];
    let Some(resp) = https_get(host, &path, &headers) else {
        log::line(&format!("download: request/read failed (truncated?) for {url}"));
        return false;
    };
    if resp.status != 200 {
        log::line(&format!("download: HTTP {} for {url}", resp.status));
        return false;
    }
    // Truncation guard #1: fewer bytes than the server said it would send. This
    // is the exact failure that used to yield a half-decoded, grainy wallpaper.
    if let Some(expected) = resp.content_length {
        if (resp.body.len() as u64) < expected {
            log::line(&format!(
                "download: truncated {}/{} bytes for {url}",
                resp.body.len(),
                expected
            ));
            return false;
        }
    }
    if resp.body.len() < 50_000 {
        log::line(&format!("download: implausibly small ({} bytes) for {url}", resp.body.len()));
        return false;
    }
    // Truncation guard #2: the bytes must actually terminate as a complete image
    // (covers chunked responses with no Content-Length).
    if !image_looks_complete(&resp.body) {
        log::line(&format!("download: incomplete image data ({} bytes) for {url}", resp.body.len()));
        return false;
    }
    // Resolution floor: skip a source with fewer than `min_pixels` total pixels
    // (e.g. under 1/5 of the desktop's pixel count) — it would look soft when
    // scaled to fill. Unknown formats report no size and are kept.
    if min_pixels > 0 {
        if let Some((iw, ih)) = image_dimensions(&resp.body) {
            let px = iw as u64 * ih as u64;
            if px < min_pixels {
                log::line(&format!(
                    "download: skipped low-res {iw}x{ih} ({px}px < {min_pixels}px floor) for {url}"
                ));
                return false;
            }
        }
    }
    match std::fs::write(dest, &resp.body) {
        Ok(()) => true,
        Err(e) => {
            log::line(&format!("download: write failed ({e}) for {}", dest.display()));
            false
        }
    }
}

/// True if `bytes` is a fully-terminated JPEG or PNG. A truncated (progressive)
/// JPEG decodes into visible grain/scanline garbage — the precise artefact this
/// guards against. Any other, unrecognised format falls through to `true` so a
/// valid-but-uncommon image is never wrongly rejected (the size floor already
/// applied in [`download_image`]).
fn image_looks_complete(bytes: &[u8]) -> bool {
    if bytes.len() < 8 {
        return false;
    }
    // JPEG: starts with SOI (FF D8), ends with EOI (FF D9). Tolerate a few
    // trailing padding bytes some encoders append after EOI.
    if bytes.starts_with(&[0xFF, 0xD8]) {
        let window = 8usize.min(bytes.len());
        return bytes[bytes.len() - window..]
            .windows(2)
            .any(|w| w[0] == 0xFF && w[1] == 0xD9);
    }
    // PNG: 8-byte signature, terminated by the IEND chunk.
    const PNG_SIG: [u8; 8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    const PNG_IEND: [u8; 8] = [0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82];
    if bytes.starts_with(&PNG_SIG) {
        return bytes.ends_with(&PNG_IEND);
    }
    true
}

/// Read an image's pixel dimensions `(width, height)` straight from its header,
/// without a full decode — cheap enough to run on every prefetched image. Only
/// JPEG (SOFn frame header) and PNG (IHDR chunk) are understood; any other or
/// malformed format returns `None`, and the caller then keeps the image (same
/// permissive stance as [`image_looks_complete`]).
fn image_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    // PNG: 8-byte signature, then the IHDR chunk whose first two fields are the
    // width and height as big-endian u32 at the fixed offsets 16 and 20.
    const PNG_SIG: [u8; 8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    if bytes.starts_with(&PNG_SIG) {
        if bytes.len() < 24 {
            return None;
        }
        let w = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
        let h = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
        return (w != 0 && h != 0).then_some((w, h));
    }

    // JPEG: walk the marker segments until a Start-Of-Frame (SOFn) reports the
    // frame's height and width. Each marker is 0xFF followed by its code (with
    // optional 0xFF fill bytes in between); most carry a 2-byte big-endian
    // length. Stop at Start-Of-Scan, where entropy-coded data begins.
    if bytes.starts_with(&[0xFF, 0xD8]) {
        let mut i = 2usize;
        while i + 1 < bytes.len() {
            if bytes[i] != 0xFF {
                i += 1;
                continue;
            }
            // Collapse any run of 0xFF fill bytes to land on the marker code.
            let mut j = i + 1;
            while j < bytes.len() && bytes[j] == 0xFF {
                j += 1;
            }
            if j >= bytes.len() {
                return None;
            }
            let marker = bytes[j];
            let seg = j + 1; // first byte after the marker code
            match marker {
                // Stand-alone markers (no length payload): padding/SOI/EOI/RSTn.
                0x01 | 0xD0..=0xD9 => {
                    i = seg;
                }
                // Start-Of-Scan: headers are done, no dimensions past here.
                0xDA => return None,
                // SOFn frame headers carry size — all C0..CF except DHT(C4),
                // JPG(C8) and DAC(CC), which are not frame headers.
                0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF => {
                    // [len_hi len_lo precision h_hi h_lo w_hi w_lo ...]
                    if seg + 6 >= bytes.len() {
                        return None;
                    }
                    let h = u32::from(u16::from_be_bytes([bytes[seg + 3], bytes[seg + 4]]));
                    let w = u32::from(u16::from_be_bytes([bytes[seg + 5], bytes[seg + 6]]));
                    return (w != 0 && h != 0).then_some((w, h));
                }
                // Any other marker: skip its length-prefixed segment.
                _ => {
                    if seg + 1 >= bytes.len() {
                        return None;
                    }
                    let len = u16::from_be_bytes([bytes[seg], bytes[seg + 1]]) as usize;
                    if len < 2 {
                        return None;
                    }
                    i = seg + len;
                }
            }
        }
        return None;
    }

    None
}

fn split_url(url: &str) -> Option<(&str, String)> {
    let rest = url.strip_prefix("https://")?;
    match rest.find('/') {
        Some(i) => Some((&rest[..i], rest[i..].to_string())),
        None => Some((rest, "/".to_string())),
    }
}

// ---------------- Update / auth transport ----------------

/// Text request (`GET` or `POST`) against `host` → `(status, body)`.
/// The caller supplies every header, including `Content-Type` for a POST.
/// `None` means the request never completed cleanly — never a partial body.
pub fn https_text(
    method: &str,
    host: &str,
    path: &str,
    headers: &[String],
    body: Option<&[u8]>,
) -> Option<(u16, String)> {
    let resp = https_request(method, host, path, headers, body)?;
    Some((resp.status, String::from_utf8_lossy(&resp.body).into_owned()))
}

/// True only for a URL inside [`BINARY_URL_PREFIX`].
///
/// Rejects the two ways a literal prefix check can be walked out of: a `..`
/// segment (which the server would resolve back up out of the release path) and a
/// backslash (which some resolvers treat as a separator). Everything else is a
/// path under the pinned owner/repo, so it can only ever be one of that
/// repository's release assets.
fn is_pinned_binary_url(url: &str) -> bool {
    url.starts_with(BINARY_URL_PREFIX) && !url.contains("..") && !url.contains('\\')
}

/// Download an update binary from the allowlisted binaries mirror, returning the
/// bytes **in memory** so the caller can verify the SHA-256 before anything
/// touches disk. `None` for a refused host, a non-200, a truncated stream, or an
/// implausible size.
pub fn download_release_binary(url: &str) -> Option<Vec<u8>> {
    if !is_pinned_binary_url(url) {
        log::line("update: refused a download URL outside the pinned binaries mirror");
        return None;
    }
    let (host, path) = split_url(url)?;
    let resp = https_request("GET", host, &path, &[], None)?;
    if resp.status != 200 {
        log::line(&format!("update: HTTP {} downloading {url}", resp.status));
        return None;
    }
    if let Some(expected) = resp.content_length {
        if (resp.body.len() as u64) < expected {
            log::line(&format!(
                "update: truncated {}/{} bytes for {url}",
                resp.body.len(),
                expected
            ));
            return None;
        }
    }
    if resp.body.len() < 50_000 || resp.body.len() > MAX_BINARY_BYTES {
        log::line(&format!("update: implausible size ({} bytes) for {url}", resp.body.len()));
        return None;
    }
    Some(resp.body)
}

/// Extract a JSON string value for `key` from a flat-ish payload. Same tiny-scan
/// approach as [`parse_source_urls`] — the update feed is a controlled shape and
/// a JSON crate would dwarf the whole binary.
pub fn json_str(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\":");
    let i = json.find(&needle)? + needle.len();
    let rest = json[i..].trim_start();
    let rest = rest.strip_prefix('"')?;
    // Values in this feed are urls / hex / semver — no escape sequences to unwrap.
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

/// Extract a JSON number value for `key`.
pub fn json_u64(json: &str, key: &str) -> Option<u64> {
    let needle = format!("\"{key}\":");
    let i = json.find(&needle)? + needle.len();
    let rest = json[i..].trim_start();
    let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
    if end == 0 {
        return None;
    }
    rest[..end].parse::<u64>().ok()
}

/// Narrow `json` to the object stored under `"key": { … }`, so a later
/// [`json_str`] cannot accidentally read a sibling object's field. Returns the
/// slice **including** the braces.
pub fn json_object<'a>(json: &'a str, key: &str) -> Option<&'a str> {
    let needle = format!("\"{key}\":");
    let start = json.find(&needle)? + needle.len();
    let rest = &json[start..];
    let open = rest.find('{')?;
    let bytes = rest.as_bytes();
    let mut depth = 0usize;
    let mut in_str = false;
    let mut escaped = false;
    for (i, &b) in bytes.iter().enumerate().skip(open) {
        if in_str {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_str = false;
            }
            continue;
        }
        match b {
            b'"' => in_str = true,
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(&rest[open..=i]);
                }
            }
            _ => {}
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_dimensions_from_ihdr() {
        // 8-byte signature, IHDR length+type, then width=3840, height=2160.
        let mut png: Vec<u8> = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
        png.extend_from_slice(&[0, 0, 0, 13]); // IHDR length
        png.extend_from_slice(b"IHDR");
        png.extend_from_slice(&3840u32.to_be_bytes());
        png.extend_from_slice(&2160u32.to_be_bytes());
        assert_eq!(image_dimensions(&png), Some((3840, 2160)));
    }

    #[test]
    fn jpeg_dimensions_from_sof0() {
        // SOI, an APP0 segment to skip over, then an SOF0 frame header carrying
        // height=2160 and width=3840.
        let jpeg: Vec<u8> = vec![
            0xFF, 0xD8, // SOI
            0xFF, 0xE0, 0x00, 0x04, 0xAA, 0xBB, // APP0, length 4 (2 payload bytes)
            0xFF, 0xC0, 0x00, 0x11, 0x08, // SOF0, length 17, precision 8
            0x08, 0x70, // height 2160
            0x0F, 0x00, // width 3840
            0x03, // remaining frame bytes (unread)
        ];
        assert_eq!(image_dimensions(&jpeg), Some((3840, 2160)));
    }

    #[test]
    fn jpeg_dimensions_tolerate_fill_bytes() {
        // Extra 0xFF fill bytes before the SOF0 marker code must be collapsed.
        let jpeg: Vec<u8> = vec![
            0xFF, 0xD8, 0xFF, 0xFF, 0xC0, 0x00, 0x11, 0x08, 0x04, 0x38, 0x07, 0x80, 0x03,
        ];
        assert_eq!(image_dimensions(&jpeg), Some((1920, 1080)));
    }

    /// The three gallery sources answer in three different shapes, and all of
    /// them go through the same tiny scanner. The ranking RPC also carries a
    /// `preview_url` per row, which must never be mistaken for the original.
    #[test]
    fn every_gallery_shape_yields_only_original_urls() {
        // 1. `verse_wallpapers?select=source_url` — the flat list.
        let flat = r#"[{"source_url":"https://a/1.jpg"},{"source_url":"https://a/2.png"}]"#;
        assert_eq!(parse_source_urls(flat), vec!["https://a/1.jpg", "https://a/2.png"]);

        // 2. `starscape_top_wallpapers` — full rows, preview alongside source.
        let top = r#"[{"image_id":"x","source_url":"https://a/1.jpg",
          "preview_url":"https://a/1-cover.jpg","votes":2,"voted":false}]"#;
        assert_eq!(parse_source_urls(top), vec!["https://a/1.jpg"]);

        // 3. `wallpaper_votes?select=verse_wallpapers(source_url)` — embedded.
        let mine = r#"[{"verse_wallpapers":{"source_url":"https://a/9.jpg"}},
          {"verse_wallpapers":{"source_url":"https://a/8.jpg"}}]"#;
        assert_eq!(parse_source_urls(mine), vec!["https://a/9.jpg", "https://a/8.jpg"]);

        // An account that upvoted nothing is a legitimate empty answer, not an
        // error — the caller falls back rather than rotating an empty list.
        assert!(parse_source_urls("[]").is_empty());
        // A null embed (a vote whose wallpaper was deleted) contributes nothing.
        assert!(parse_source_urls(r#"[{"verse_wallpapers":null}]"#).is_empty());
    }

    #[test]
    fn unknown_format_reports_no_size() {
        assert_eq!(image_dimensions(&[0x00, 0x01, 0x02, 0x03, 0x04, 0x05]), None);
        assert_eq!(image_dimensions(&[]), None);
    }

    /// A realistic `desktop-latest?product=starscape` body.
    const FEED: &str = r#"{"version":"0.4.0","notes":"Starscape 0.4.0","releaseDate":"2026-07-26T10:00:00Z",
      "platforms":{"win-x64":{"url":"https://github.com/o/r/releases/download/t/a.exe","kind":"exe","sha256":"aabb","size_bytes":312320},
      "win-x64-beta":{"url":"https://github.com/o/r/releases/download/t/a-beta.exe","kind":"exe","sha256":"ccdd","size_bytes":312321}},
      "channel":"beta","product":"starscape"}"#;

    #[test]
    fn the_binary_pin_covers_owner_and_repo_not_just_the_host() {
        assert!(is_pinned_binary_url(
            "https://github.com/StarOrga/Verse-Companion-Binaries/releases/download/wallpaper-app-v0.4.0/starscape-wallpaper-0.4.0-beta.exe"
        ));
        // The finding this test exists for: any GitHub account can host a release
        // asset, so a host-only allowlist pins nothing.
        assert!(!is_pinned_binary_url(
            "https://github.com/attacker/evil/releases/download/x/starscape-wallpaper.exe"
        ));
        assert!(!is_pinned_binary_url(
            "https://github.com/StarOrga/Star-Citizen-Companion-Web/releases/download/x/a.exe"
        ));
        // Prefix-walking, scheme downgrade, and lookalike hosts.
        assert!(!is_pinned_binary_url(
            "https://github.com/StarOrga/Verse-Companion-Binaries/releases/download/../../../attacker/evil/releases/download/x/a.exe"
        ));
        assert!(!is_pinned_binary_url(
            "https://github.com/StarOrga/Verse-Companion-Binaries/releases/download/x\\..\\a.exe"
        ));
        assert!(!is_pinned_binary_url(
            "http://github.com/StarOrga/Verse-Companion-Binaries/releases/download/x/a.exe"
        ));
        assert!(!is_pinned_binary_url(
            "https://github.com.attacker.test/StarOrga/Verse-Companion-Binaries/releases/download/x/a.exe"
        ));
        assert!(!is_pinned_binary_url("https://objects.githubusercontent.com/whatever"));
        assert!(!is_pinned_binary_url(""));
    }

    #[test]
    fn json_str_reads_scalar_fields() {
        assert_eq!(json_str(FEED, "version").as_deref(), Some("0.4.0"));
        assert_eq!(json_str(FEED, "channel").as_deref(), Some("beta"));
        assert_eq!(json_str(FEED, "missing"), None);
    }

    #[test]
    fn json_u64_reads_numbers() {
        assert_eq!(json_u64(FEED, "size_bytes"), Some(312320));
        assert_eq!(json_u64(FEED, "version"), None); // string, not a number
        assert_eq!(json_u64(FEED, "missing"), None);
    }

    #[test]
    fn json_object_scopes_the_right_platform() {
        let beta = json_object(FEED, "win-x64-beta").expect("beta asset");
        assert_eq!(json_str(beta, "sha256").as_deref(), Some("ccdd"));
        assert_eq!(json_u64(beta, "size_bytes"), Some(312321));
        assert!(beta.ends_with('}'));

        // The generic key must not bleed into the "-beta" sibling.
        let base = json_object(FEED, "win-x64").expect("base asset");
        assert_eq!(json_str(base, "sha256").as_deref(), Some("aabb"));
    }

    #[test]
    fn json_object_handles_nesting_and_missing_keys() {
        let nested = r#"{"a":{"b":{"c":1},"d":"}"},"e":2}"#;
        assert_eq!(json_object(nested, "a"), Some(r#"{"b":{"c":1},"d":"}"}"#));
        assert_eq!(json_object(nested, "zzz"), None);
    }

    /// One Stingray render, three crops, exactly as the live table holds them:
    /// a 21:9 `primary`, a 16:9 `ratio` and an ungrouped landscape alongside.
    const VARIANT_LIST: &str = r#"[
      {"source_url":"https://a/ultra.jpg","variant_group":"ultra","variant_role":"primary","width":3840,"height":1646},
      {"source_url":"https://a/wide.jpg","variant_group":"ultra","variant_role":"ratio","width":1920,"height":1080},
      {"source_url":"https://a/lone.jpg","variant_group":null,"variant_role":"single","width":2560,"height":1440}
    ]"#;

    #[test]
    fn variant_rows_read_group_and_size_per_object() {
        let rows = parse_variant_rows(VARIANT_LIST);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].group, "ultra");
        assert_eq!((rows[0].width, rows[0].height), (3840, 1646));
        // A null `variant_group` keys the row on itself — a group of one.
        assert_eq!(rows[2].group, "https://a/lone.jpg");
    }

    #[test]
    fn a_row_without_a_size_parses_but_claims_no_shape() {
        let rows = parse_variant_rows(
            r#"[{"source_url":"https://a/x.jpg","variant_group":null,"width":null,"height":null}]"#,
        );
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].width, rows[0].height), (0, 0));
        assert!(shape_distance(&rows[0], 16.0 / 9.0).is_infinite());
    }

    /// The feedback in one assertion: a group yields ONE url, and which one
    /// depends on the monitor.
    #[test]
    fn each_screen_pulls_the_crop_that_fits_it() {
        let rows = parse_variant_rows(VARIANT_LIST);

        // 21:9 ultrawide — the 3840x1646 cut, though it has fewer rows to spare.
        let ultra = collapse_variant_groups(&rows, 3440, 1440, LIST_WALLPAPERS);
        assert_eq!(ultra, vec!["https://a/ultra.jpg", "https://a/lone.jpg"]);

        // 16:9 — the 1920x1080 cut wins on SHAPE despite carrying 2.1 MP
        // against the ultrawide's 6.3 MP. That is the point of keeping both.
        let wide = collapse_variant_groups(&rows, 2560, 1440, LIST_WALLPAPERS);
        assert_eq!(wide, vec!["https://a/wide.jpg", "https://a/lone.jpg"]);
    }

    #[test]
    fn an_unknown_screen_size_falls_back_to_the_biggest_member() {
        let rows = parse_variant_rows(VARIANT_LIST);
        let any = collapse_variant_groups(&rows, 0, 0, LIST_WALLPAPERS);
        assert_eq!(any, vec!["https://a/ultra.jpg", "https://a/lone.jpg"]);
    }

    #[test]
    fn same_shape_members_collapse_to_the_higher_resolution_one() {
        // No genuinely different ratio in this group, so the server would mark
        // the small one `duplicate` and never send it — but if it ever does,
        // the client must not cycle both.
        let rows = parse_variant_rows(
            r#"[{"source_url":"https://a/small.jpg","variant_group":"g","width":1280,"height":720},
                {"source_url":"https://a/big.jpg","variant_group":"g","width":3840,"height":2160}]"#,
        );
        assert_eq!(
            collapse_variant_groups(&rows, 1920, 1080, LIST_WALLPAPERS),
            vec!["https://a/big.jpg"]
        );
    }

    #[test]
    fn collapsing_keeps_feed_order_and_honours_the_cap() {
        let rows = parse_variant_rows(VARIANT_LIST);
        // First-seen order: the group appears before the lone row and keeps
        // that slot even when a later member wins it.
        assert_eq!(collapse_variant_groups(&rows, 2560, 1440, 1), vec!["https://a/wide.jpg"]);
        assert!(collapse_variant_groups(&[], 2560, 1440, LIST_WALLPAPERS).is_empty());
    }

    #[test]
    fn truncated_headers_report_no_size() {
        // PNG signature but no IHDR payload.
        assert_eq!(image_dimensions(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), None);
        // JPEG SOI with a dangling marker.
        assert_eq!(image_dimensions(&[0xFF, 0xD8, 0xFF]), None);
    }
}
