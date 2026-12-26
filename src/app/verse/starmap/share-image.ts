/**
 * The gallery share pattern for a rendered image: the native share sheet with
 * the PNG attached where the browser can share files, otherwise the link goes
 * to the clipboard. Returns the channel used, null when the user dismissed the
 * sheet, 'failed' when nothing left the page (the caller has to say so).
 */
export async function shareImage(
  blob: Blob,
  filename: string,
  title: string,
  url: string,
): Promise<'native' | 'copy' | 'failed' | null> {
  if (navigator.share) {
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      const files = navigator.canShare?.({ files: [file] }) ? { files: [file] } : {};
      await navigator.share({ ...files, title, url });
      return 'native';
    } catch (err) {
      if ((err as { name?: unknown } | null)?.name === 'AbortError') return null;
      // Refused (rendering outlived the click, no target): the link still goes to the clipboard.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copy';
  } catch {
    return 'failed';
  }
}
