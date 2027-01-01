/**
 * The app-wide background scene (beta `shell`, concept 2026-11-09 Kamera-Welt):
 * ONE world — the Verse planet with its four set pieces (News, Patches,
 * Galerie planets, the Sternkarte constellation), the admin station in orbit,
 * the HQ ground station on top of the planet, the Codex holotable glow off to the
 * right — and one camera over it. Every page is a camera POSE on that world;
 * a navigation never swaps or fades the background, the camera flies on a
 * straight path from wherever it stands to the target pose (`poseAt`).
 *
 * Units: the world is laid out in `vw` exactly like the mock (rounds/05.html,
 * `.d5-world`, 350 × 262.5 cqw at a 100-cqw stage). A pose is the mock's
 * `transform: scale(s) translate(x, y)` with `transform-origin: 0 0`, so a
 * world point w lands on screen at `s · (w + t)`.
 *
 * There is one planet, the scene's: the live WebGL planet (`sc-briefing-planet`)
 * is mounted in the scene, anchored to the world's planet. The Verse hub draws
 * none of its own and lends the scene its layout (`VerseAnchors`), so there are
 * never two planets (r3 „zwei riesen planeten“) and leaving /verse is a camera move.
 */

/** A camera pose: zoom and the world translation in vw (mock `scale(s) translate(x, y)`). */
export interface CameraPose {
  readonly s: number;
  readonly x: number;
  readonly y: number;
}

/** The objects of the world that a pose shows or hides (per-pose isolation, C5). */
export type SceneObject = 'planet' | 'news' | 'patches' | 'gallery' | 'starmap' | 'station' | 'hqst' | 'holo';

export const SCENE_OBJECTS: readonly SceneObject[] = ['planet', 'news', 'patches', 'gallery', 'starmap', 'station', 'hqst', 'holo'];

/** Every named place the camera can stand. `deep` = pages outside the areas (settings, profile, …). */
export type ScenePoseId =
  | 'entrance'
  | 'verse'
  | 'news'
  | 'patches'
  | 'gallery'
  | 'starmap'
  | 'codex'
  | 'codex-index'
  | 'hq'
  | 'hq-sub'
  | 'admin'
  | 'admin-sub'
  | 'deep';

/** World rectangles of the set pieces (vw, mock `.d5-o-*` / `.d5-o-hi-*`). */
export const WORLD_RECTS: Readonly<Record<'planet' | 'news' | 'patches' | 'gallery' | 'starmap' | 'station' | 'hqst' | 'holo', readonly [number, number, number, number]>> = {
  planet: [69.688, 85.75, 160, 160],
  news: [103.438, 82.938, 6, 6],
  patches: [114.625, 80, 4.625, 4.625],
  gallery: [181.5, 79.313, 6, 6],
  starmap: [169, 76.688, 5.938, 4.375],
  station: [124.313, 73.5, 6.063, 4.375],
  hqst: [145.188, 81.4, 9, 4.5],
  holo: [225, 37.5, 100, 56.25],
};

const VERSE: CameraPose = { s: 1, x: -100, y: -50 };
/**
 * News, Patches, Galerie: the door planet at the left edge, only its rim inside the page
 * (patch board concept 20261110-1749, round 4 mock at 1895 px: 580 px wide, left -400 px,
 * top 70 px = frame x -21.1 vw, y 3.7 vw, w 30.6 vw). The owner asked for exactly that size
 * on News and Patches alike (2026-11-22, "damit wir wieder einheitlich sind").
 */
const NEWS: CameraPose = { s: 5.1, x: -107.575, y: -82.2125 };

/**
 * The pose that puts `rect` where the News pose puts the News planet (big,
 * cut by the left edge), so Patches and Galerie frame their planets the same way.
 */
export function framedLikeNews(rect: readonly [number, number, number, number]): CameraPose {
  const [nx, ny, nw] = WORLD_RECTS.news;
  const sx = NEWS.s * (nx + NEWS.x);
  const sy = NEWS.s * (ny + NEWS.y);
  const s = (NEWS.s * nw) / rect[2];
  return { s, x: sx / s - rect[0], y: sy / s - rect[1] };
}

/**
 * How much larger the Patches planet stands than the News planet (patch board
 * concept 20261110-1749, item 10: "größer, aber nicht weiter reinrücken"). The
 * planet grows to the LEFT: its right (inner) edge and its vertical centre stay
 * where the News frame puts them, so it never moves further under the page.
 */
export const PATCHES_PLANET_GROW = 1;

/**
 * How far the grown Patches planet steps OUT of the page, as a share of the News
 * planet's width. On News the planet's inner edge already reaches the page's
 * first letters; the bigger Patches planet must not sit under text (QA wave 3,
 * 2026-11-21: it covered the first letters of the 4.10.3 bullets), so its inner
 * edge moves outwards — never further in.
 */
export const PATCHES_PLANET_OUT = 0;

/** Screen frame of a door planet: News-like, grown leftwards around its centre line, inner edge moved out by `out`. */
function grownFrame(grow: number, out = 0): { x: number; y: number; w: number } {
  const w = NEWS.s * WORLD_RECTS.news[2];
  const x = NEWS.s * (WORLD_RECTS.news[0] + NEWS.x);
  const y = NEWS.s * (WORLD_RECTS.news[1] + NEWS.y);
  return { x: x + w - w * grow - w * out, y: y + (w - w * grow) / 2, w: w * grow };
}

/** Pose that frames `rect` like the News planet, scaled by `grow` around its right edge / centre. */
export function framedLikeNewsGrown(rect: readonly [number, number, number, number], grow: number, out = PATCHES_PLANET_OUT): CameraPose {
  const f = grownFrame(grow, out);
  const s = f.w / rect[2];
  return { s, x: f.x / s - rect[0], y: f.y / s - rect[1] };
}

export interface ScenePoseDef {
  readonly cam: CameraPose;
  /** Objects shown at rest (opacity); every other object fades out during the flight. */
  readonly show: Partial<Record<SceneObject, number>>;
  /** Dimming veil, 0 = none (HQ `.d5-calm` = 0.38). */
  readonly veil: number;
}

export const POSES: Readonly<Record<ScenePoseId, ScenePoseDef>> = {
  // First visit: the camera far out, the whole world small (mock `d5-pb-main-cam` 0 %).
  entrance: { cam: { s: 0.42, x: -30.952, y: -11.161 }, show: { planet: 1, hqst: 1, holo: 1 }, veil: 0 },
  // The one planet is the scene's (G1); the hub's doors stand over the scene's pieces, which only
  // show while the camera carries them away (data-carry, shell-scene.component.scss).
  verse: { cam: VERSE, show: { planet: 1, hqst: 1, holo: 1 }, veil: 0 },
  news: { cam: NEWS, show: { news: 1 }, veil: 0 },
  patches: { cam: framedLikeNewsGrown(WORLD_RECTS.patches, PATCHES_PLANET_GROW), show: { patches: 1 }, veil: 0 },
  gallery: { cam: framedLikeNews(WORLD_RECTS.gallery), show: { gallery: 1 }, veil: 0 },
  // The constellation morphs into the star map; the big planet stays faint, Galerie is gone (r4).
  starmap: { cam: { s: 3, x: -155.427, y: -70.5 }, show: { starmap: 1, planet: 0.3 }, veil: 0 },
  codex: { cam: { s: 1, x: -225, y: -37.5 }, show: { planet: 1, holo: 1 }, veil: 0 },
  // Below the holotable: an even background for the index (r2 „gleichmäßiger hintergrund“).
  'codex-index': { cam: { s: 1.2, x: -233.021, y: -87.813 }, show: { planet: 1 }, veil: 0.22 },
  // On the planet's night side, right half, zoomed in: only a calm hint of city lights.
  hq: { cam: { s: 3.6, x: -162.986, y: -120.313 }, show: { planet: 1, hqst: 1 }, veil: 0.38 },
  // Further HQ pages continue straight below HQ (r3 „einfach darunter“).
  'hq-sub': { cam: { s: 3.6, x: -162.986, y: -135.938 }, show: { planet: 1, hqst: 1 }, veil: 0.38 },
  // Only the station, big; no planet (r3). It stands right of the cards, in the slot the admin hub
  // lends (`adminSlot`); this default frames it where that slot sits at 1600 × 900.
  admin: { cam: { s: 3.586, x: -105.959, y: -66.616 }, show: { station: 1 }, veil: 0 },
  // The admin tools below the hub are dense card pages: the station would sit in a gap between two cards
  // and read as a stray image over the UI, so only the sky stays, calmed by a veil.
  'admin-sub': { cam: { s: 3.586, x: -105.959, y: -66.616 }, show: {}, veil: 0.22 },
  // Pages outside the areas: the Verse view with its planet, under a veil (minor-page playbook dims the scene).
  deep: { cam: VERSE, show: { planet: 1, hqst: 1, holo: 1 }, veil: 0.45 },
};

// ── G1: one planet in one world ─────────────────────────────────────────────
// The hub no longer draws a planet of its own; it lends the scene its layout instead. It
// measures, at scroll 0, where its (invisible) planet geometry `.brief-world` and its three
// planet doors stand and hands those viewport rects over (`VerseAnchors`). The scene then
// stands the `verse` camera so the world's planet lands exactly on the hub's planet, and
// moves its News / Patches / Galerie pieces under the doors — so leaving /verse is a camera
// move of the very same objects, never a swap.

/** Viewport rectangle in vw (`left, top, width, height`, document position at scroll 0). */
export type VwRect = readonly [number, number, number, number];
export type VerseDoor = 'news' | 'patches' | 'gallery';
export interface VerseAnchors {
  /** The hub's planet geometry (160 vw wide, its top is the rim). */
  readonly planet: VwRect;
  readonly doors: Partial<Record<VerseDoor, VwRect>>;
  /** The hub's star map link: the Sternkarte piece starts its flight there ({@link starmapCarry}). */
  readonly starmap?: VwRect;
}

/** Where the News pose frames its planet on screen (vw): big, cut by the left edge. */
const NEWS_FRAME = {
  x: NEWS.s * (WORLD_RECTS.news[0] + NEWS.x),
  y: NEWS.s * (WORLD_RECTS.news[1] + NEWS.y),
  w: NEWS.s * WORLD_RECTS.news[2],
};

/** The pose that frames `rect` (world vw) the way the News pose frames the News planet. */
export function framedLike(rect: readonly [number, number, number, number], grow = 1): CameraPose {
  if (grow !== 1) return framedLikeNewsGrown(rect, grow);
  const s = NEWS_FRAME.w / rect[2];
  return { s, x: NEWS_FRAME.x / s - rect[0], y: NEWS_FRAME.y / s - rect[1] };
}

/** The `verse` camera that puts the world's planet on the hub's planet (`anchors.planet`). */
export function verseCam(anchors: VerseAnchors | null): CameraPose {
  if (!anchors) return VERSE;
  const [l, t, w] = anchors.planet;
  const [px, py, pw] = WORLD_RECTS.planet;
  const s = w > 0 ? w / pw : 1;
  return { s, x: l / s - px, y: t / s - py };
}

/** World rects of the three doors at the `verse` camera (screen = s · (world + t)). */
export function doorRects(anchors: VerseAnchors | null): Record<VerseDoor, readonly [number, number, number, number]> {
  const cam = verseCam(anchors);
  const out = { news: WORLD_RECTS.news, patches: WORLD_RECTS.patches, gallery: WORLD_RECTS.gallery };
  for (const d of ['news', 'patches', 'gallery'] as const) {
    const r = anchors?.doors[d];
    if (r) out[d] = [r[0] / cam.s - cam.x, r[1] / cam.s - cam.y, r[2] / cam.s, r[3] / cam.s];
  }
  return out;
}

/**
 * Where the Sternkarte piece starts when the camera leaves the hub: the offset (world vw) and scale
 * that put it on the hub's star map link. The link hangs top left in the hub's sky while the piece keeps
 * the place its pose frames, so it glides over during the flight. No link measured: it stays put.
 */
export function starmapCarry(anchors: VerseAnchors | null): { readonly x: number; readonly y: number; readonly s: number } {
  const link = anchors?.starmap;
  if (!link || !(link[2] > 0)) return { x: 0, y: 0, s: 1 };
  const cam = verseCam(anchors);
  const [l, t, w, h] = WORLD_RECTS.starmap;
  return {
    x: (link[0] + link[2] / 2) / cam.s - cam.x - (l + w / 2),
    y: (link[1] + link[3] / 2) / cam.s - cam.y - (t + h / 2),
    s: link[2] / cam.s / w,
  };
}

/**
 * The pose that fits world `rect` into the viewport slot `slot` (vw, at scroll 0): as large as the
 * slot allows, centred in it — the admin station in the free cell beside the hub's cards.
 */
export function framedInto(rect: readonly [number, number, number, number], slot: VwRect): CameraPose {
  const [sl, st, sw, sh] = slot;
  const s = Math.max(0.05, Math.min(sw / rect[2], sh / rect[3]));
  const cx = sl + sw / 2;
  const cy = st + sh / 2;
  return { s, x: cx / s - (rect[0] + rect[2] / 2), y: cy / s - (rect[1] + rect[3] / 2) };
}

// ── Wide windows ────────────────────────────────────────────────────────────
// The poses are composed for a picture of the usual shape. In a wider window (ultrawide, several
// monitors) the same vw would blow every planet up past the window's height, so the picture keeps
// its shape: at most 2.35 times as wide as the window is high (`--sc-su` in styles.scss), standing
// in the middle of the UI's monitor. The sky fills the rest.

/** The picture inside the window: its width as a share of the window's, its centre and left edge in vw. */
export interface SceneFrame {
  readonly k: number;
  readonly mid: number;
  readonly left: number;
}

export const FULL_FRAME: SceneFrame = { k: 1, mid: 50, left: 0 };

/** Same numbers as `--sc-su` (core/_screen-span.scss). */
const STAGE_MAX_RATIO = 2.35;
const STAGE_MIN_PX = 1460;

/** The picture of a `w` × `h` px window whose UI keeps off `l` / `r` px (core/screen-span.ts). */
export function sceneFrame(w: number, h: number, insets: { readonly l: number; readonly r: number } = { l: 0, r: 0 }): SceneFrame {
  if (!(w > 0)) return FULL_FRAME;
  const room = w - insets.l - insets.r;
  const picture = Math.min(room, Math.max(STAGE_MIN_PX, STAGE_MAX_RATIO * h));
  if (picture >= w) return FULL_FRAME;
  return { k: picture / w, mid: ((insets.l + room / 2) / w) * 100, left: (insets.l / w) * 100 };
}

/** The door planets hang on the left edge of the UI's monitor, every other pose on its centre line. */
const LEFT_POSES: ReadonlySet<ScenePoseId> = new Set<ScenePoseId>(['news', 'patches', 'gallery']);

/** Pose `p` (composed for the full window) inside the picture `f`; `undo` takes it out again. */
export function framePose(p: CameraPose, id: ScenePoseId, f: SceneFrame, undo = false): CameraPose {
  if (f.k === 1) return p;
  const shift = LEFT_POSES.has(id) ? f.left : f.mid - 50 * f.k;
  if (undo) return { s: p.s / f.k, x: p.x - shift / p.s, y: p.y };
  const s = p.s * f.k;
  return { s, x: p.x + shift / s, y: p.y };
}

/** A pose's camera, following the layout a page has lent (the hub's planet and doors, the admin hub's station slot). */
export function poseCam(id: ScenePoseId, anchors: VerseAnchors | null, adminSlot: VwRect | null = null, frame: SceneFrame = FULL_FRAME): CameraPose {
  // What a page measured on screen already stands where it belongs.
  if (id === 'admin' && adminSlot) return framedInto(WORLD_RECTS.station, adminSlot);
  if (id === 'verse' && anchors) return verseCam(anchors);
  let cam = POSES[id].cam;
  if (anchors && id === 'patches') cam = framedLike(doorRects(anchors)[id], PATCHES_PLANET_GROW);
  else if (anchors && (id === 'news' || id === 'gallery')) cam = framedLike(doorRects(anchors)[id]);
  return framePose(cam, id, frame);
}

/** Viewport px rect (getBoundingClientRect + scroll) → vw rect. */
export function toVwRect(r: { left: number; top: number; width: number; height: number }, scrollY: number, viewportW: number): VwRect {
  const k = 100 / (viewportW || 1);
  return [r.left * k, (r.top + scrollY) * k, r.width * k, r.height * k];
}

/** Main ↔ main flight (r2 decision). */
export const SCENE_FLIGHT_MS = 1100;
/** Leaving the HQ for another area: first out of the planet's surface, then across (two blended phases, one move). */
export const SCENE_EXIT_MS = 1700;
/** Share of the exit flight after which the camera is out, and the share at which the way across begins (they overlap, so it never stops). */
export const SCENE_EXIT_OUT = 0.6;
export const SCENE_EXIT_ACROSS = 0.35;
/** Veil over the HQ's ground while the star chart stands on it: bodies, orbits and labels stay clear. */
export const SCENE_COVER_VEIL = 0.6;
/** Push-in towards the clicked element / pull-out on back (detail playbook `d4-pb-detail`). */
export const SCENE_PUSH_MS = 700;
/** Reduced motion: crossfade instead of any flight. */
export const SCENE_FADE_MS = 420;
/**
 * Share of a flight over which the objects the target pose does not show fade out: they are gone
 * by mid-flight (r3 „nicht die andere planeten sehen“); objects the pose shows fade in over the whole flight.
 */
export const SCENE_FADE_OUT_SHARE = 0.45;
/** Zoom factor of a push-in towards the clicked element. */
export const SCENE_PUSH_ZOOM = 1.12;
/** Extra veil on a pushed-in (detail) page. */
export const SCENE_PUSH_VEIL = 0.15;

/** Ease-in-out cubic (parity: „ease-in-out cubic“). */
export function easeInOutCubic(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/**
 * The straight camera path between two poses at progress `u` (0…1, already
 * eased): zoom interpolates logarithmically about the one world point both
 * poses put on the same screen spot, so that point stands still and every
 * other point moves on a straight line — no swing, no direction change (C3).
 * Equal zoom: a plain linear pan.
 */
export function poseAt(a: CameraPose, b: CameraPose, u: number): CameraPose {
  if (u <= 0) return a;
  if (u >= 1) return b;
  if (Math.abs(a.s - b.s) < 1e-9) return { s: a.s, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  const s = a.s * Math.pow(b.s / a.s, u);
  // Fixed point F (world): a.s·(F + a.t) = b.s·(F + b.t).
  const fx = (b.s * b.x - a.s * a.x) / (a.s - b.s);
  const fy = (b.s * b.y - a.s * a.y) / (a.s - b.s);
  const cx = a.s * (fx + a.x);
  const cy = a.s * (fy + a.y);
  return { s, x: cx / s - fx, y: cy / s - fy };
}

/**
 * The exit path at linear time `t` (0…1): out from `a` to `via`, then across to `b`. The second leg starts
 * before the first has ended and always from where the first stands, so the camera neither stops nor cuts.
 */
export function exitAt(a: CameraPose, via: CameraPose, b: CameraPose, t: number): CameraPose {
  const out = poseAt(a, via, easeInOutCubic(t / SCENE_EXIT_OUT));
  return poseAt(out, b, easeInOutCubic((t - SCENE_EXIT_ACROSS) / (1 - SCENE_EXIT_ACROSS)));
}

/** The poses on the planet's surface. */
export function isHqPose(id: ScenePoseId): boolean {
  return id === 'hq' || id === 'hq-sub';
}

/** Leaving the HQ sideways needs the way out first; the hub's own view (and `deep`, which shares it) is the way out itself. */
export function exitsHq(from: ScenePoseId, to: ScenePoseId): boolean {
  return isHqPose(from) && !isHqPose(to) && to !== 'verse' && to !== 'deep';
}

/** The CSS transform of a pose (world layer). */
export function poseTransform(p: CameraPose): string {
  return `scale(${round(p.s)}) translate(${round(p.x)}vw, ${round(p.y)}vw)`;
}

/** The furthest the sky moves (vw). */
const SKY_ROOM = 21;

/** The sky follows the camera damped (stars far away move less than the planet). */
export function skyTransform(p: CameraPose): string {
  const s = 1 + (Math.max(0.3, p.s) - 1) * 0.035;
  // The sky reaches 24 vw past the window: a pose framed into a wide window never pulls its edge in.
  const at = (d: number): number => round(Math.min(SKY_ROOM, Math.max(-SKY_ROOM, d * 0.12)));
  return `translate(${at(p.x - VERSE.x)}vw, ${at(p.y - VERSE.y)}vw) scale(${round(s)})`;
}

/** `pose` zoomed by `k` about the screen point `(px, py)` (vw) — the push-in towards a clicked element. */
export function zoomAbout(p: CameraPose, k: number, px: number, py: number): CameraPose {
  const s = p.s * k;
  return { s, x: px / s - px / p.s + p.x, y: py / s - py / p.s + p.y };
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Path without query / fragment / trailing slash. */
export function scenePath(url: string): string {
  const path = url.split(/[?#]/, 1)[0] ?? '';
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

const VERSE_SUB: Readonly<Record<string, ScenePoseId>> = { news: 'news', patches: 'patches', gallery: 'gallery', explorer: 'starmap' };

/**
 * Where a URL stands: its pose, and how many segments it lies below that
 * pose's own page (`depth` > 0 = pushed in towards the clicked element).
 */
export function sceneTargetOf(url: string): { pose: ScenePoseId; depth: number } {
  const parts = scenePath(url).split('/').filter(Boolean);
  const [a, b] = parts;
  if (a === 'verse') {
    if (!b) return { pose: 'verse', depth: 0 };
    const sub = VERSE_SUB[b];
    return sub ? { pose: sub, depth: parts.length - 2 } : { pose: 'deep', depth: 0 };
  }
  if (a === 'codex') return b ? { pose: 'codex-index', depth: parts.length - 2 } : { pose: 'codex', depth: 0 };
  if (a === 'hq') return b ? { pose: 'hq-sub', depth: parts.length - 2 } : { pose: 'hq', depth: 0 };
  if (a === 'admin') return b === 'hub' ? { pose: 'admin', depth: 0 } : { pose: 'admin-sub', depth: 0 };
  return { pose: 'deep', depth: 0 };
}

/** The Verse hub itself (the footer keeps its stage mode off there). */
export function isVerseHome(url: string): boolean {
  return scenePath(url) === '/verse';
}
