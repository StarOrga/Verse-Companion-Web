/**
 * A modal window stands in front of the page. The search keys leave it alone: a search opened from a key would come up
 * beneath it, on a page that is inert.
 */
export function isModalOpen(): boolean {
  return typeof document !== 'undefined' && !!document.querySelector('[aria-modal="true"], dialog[open]');
}
