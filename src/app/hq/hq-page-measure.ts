/** Right edge of the HQ rail: its inset (24px), one 36px stop and a 12px gap to the page. */
export const HQ_RAIL_CLEAR_PX = 72;

/** How far a page whose frame starts at `left` has to step aside so nothing of it lies under the rail. */
export function railClearance(left: number, clear: number = HQ_RAIL_CLEAR_PX): number {
  return Math.max(0, Math.ceil(clear - left));
}

/**
 * The height outside the HQ page frame that has to stay in the window: everything above the frame (its top in the
 * document) plus the main area's bottom padding and the footer below it. The frame takes the rest of the window.
 */
export function hqReserve(host: HTMLElement): number {
  const top = host.getBoundingClientRect().top + window.scrollY;
  const main = host.closest('main');
  const pad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
  // The footer's host lays out as contents: its own <footer> carries the height.
  const footer = document.querySelector('sc-footer > footer') ?? document.querySelector('sc-footer');
  const foot = footer ? footer.getBoundingClientRect().height : 0;
  return Math.max(0, Math.ceil(top + pad + foot));
}
