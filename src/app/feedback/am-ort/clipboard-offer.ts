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

/**
 * Offer this clipboard image? Not when the person already turned it down, and
 * not when it is already attached to this topic (a re-aim keeps the text and
 * its attachments) — then the page screenshot is taken as before.
 */
export function shouldOfferClipboard(hash: string, seen: { dismissed: ReadonlySet<string>; attached: ReadonlySet<string> }): boolean {
  return !seen.dismissed.has(hash) && !seen.attached.has(hash);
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
 * bubble. Throws only what `navigator.clipboard.read()` throws.
 */
export async function readClipboardImage(gesture: boolean, nav: Navigator = navigator): Promise<ClipboardImage | null> {
  const canRead = typeof nav.clipboard?.read === 'function';
  const permission = canRead ? await clipboardPermission(nav) : 'unknown';
  if (!mayReadClipboard({ canRead, permission, gesture })) return null;
  const items = await nav.clipboard.read();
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
