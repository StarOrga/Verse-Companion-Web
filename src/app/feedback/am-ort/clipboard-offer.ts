/**
 * #531: an image already in the clipboard is offered for a new topic instead
 * of the automatic page screenshot. These are the pure decisions; reading the
 * clipboard lives in `readClipboardImage` and the dock service.
 */

/** What `navigator.permissions` says about `clipboard-read`; `unknown` = the query is not supported. */
export type ClipboardPermission = 'granted' | 'prompt' | 'denied' | 'unknown';

/**
 * May the clipboard be read now? Only with the async Clipboard API, and only
 * when the permission is granted, or when it would be asked inside the gesture
 * that opened the bubble (Chromium asks once, then remembers). A denied or
 * unknown permission (Firefox / Safari would show their own paste popup on
 * every new topic) never reads: the page screenshot stays.
 */
export function mayReadClipboard(p: { canRead: boolean; permission: ClipboardPermission; gesture: boolean }): boolean {
  if (!p.canRead) return false;
  if (p.permission === 'granted') return true;
  return p.permission === 'prompt' && p.gesture;
}

/** The image type a clipboard item offers (PNG first, the format browsers write); null = no image. */
export function clipboardImageType(types: readonly string[]): string | null {
  if (types.includes('image/png')) return 'image/png';
  return types.find((t) => t.startsWith('image/')) ?? null;
}

/** What a new topic starts with: the question about the clipboard image, the page screenshot, or nothing more. */
export type FirstPicture = 'offer' | 'screenshot' | 'none';

/**
 * No clipboard image, or one the person already turned down: the page screenshot
 * as before. An image this topic already carries (a re-aim keeps text and
 * attachments) stands in for the screenshot, so nothing is added. Else: ask.
 */
export function firstPicture(
  hash: string | null,
  seen: { dismissed: ReadonlySet<string>; attached: ReadonlySet<string> },
): FirstPicture {
  if (hash === null) return 'screenshot';
  if (seen.attached.has(hash)) return 'none';
  return seen.dismissed.has(hash) ? 'screenshot' : 'offer';
}

/** `work`, or null once `ms` have passed: a permission prompt nobody answers must not hold anything back. */
export function orNullAfter<T>(work: Promise<T | null>, ms: number): Promise<T | null> {
  return new Promise<T | null>((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Does a paste bring an image along? */
export function pastesImage(e: ClipboardEvent): boolean {
  return Array.from(e.clipboardData?.items ?? []).some((it) => it.kind === 'file' && it.type.startsWith('image/'));
}

/** A clipboard image read for a new topic. */
export interface ClipboardImage {
  file: File;
  /** SHA-256 of the bytes, so the same image is recognised again. */
  hash: string;
}

/** The permission state for `clipboard-read`, `unknown` when the browser cannot say. */
export async function clipboardPermission(nav: Navigator = navigator): Promise<ClipboardPermission> {
  try {
    const status = await nav.permissions?.query({ name: 'clipboard-read' as PermissionName });
    const state = status?.state;
    return state === 'granted' || state === 'prompt' || state === 'denied' ? state : 'unknown';
  } catch {
    // Firefox and Safari reject the name: the browser cannot say.
    return 'unknown';
  }
}

/**
 * The first image in the clipboard, or null (no image, not allowed, not
 * supported). `gesture` must be read synchronously in the click that opened the
 * bubble. A refused read (the prompt turned down or dismissed, the window not
 * focused) is an answer, not a failure: null. Throws what else goes wrong.
 */
export async function readClipboardImage(gesture: boolean, nav: Navigator = navigator): Promise<ClipboardImage | null> {
  const canRead = typeof nav.clipboard?.read === 'function';
  const permission = canRead ? await clipboardPermission(nav) : 'unknown';
  if (!mayReadClipboard({ canRead, permission, gesture })) return null;
  let items: ClipboardItems;
  try {
    items = await nav.clipboard.read();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotAllowedError') return null;
    throw err;
  }
  for (const item of items) {
    const type = clipboardImageType(item.types);
    if (!type) continue;
    const blob = await item.getType(type);
    const bytes = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    const ext = type.split('/')[1]?.split('+')[0] || 'png';
    return { file: new File([bytes], `clipboard.${ext}`, { type }), hash };
  }
  return null;
}
