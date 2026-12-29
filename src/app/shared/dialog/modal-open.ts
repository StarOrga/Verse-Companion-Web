/**
 * A modal window stands in front of the page. The search keys leave it alone: a search opened from a key would come up
 * beneath it, on a page that is inert. A window that is mounted but not shown (the minimised feedback panel keeps its
 * open topic) stands in front of nothing.
 */
export function isModalOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return Array.from(document.querySelectorAll('[aria-modal="true"], dialog[open]')).some((el) => el.checkVisibility());
}
