/**
 * Width of a Verse list subpage (News, Patches, Gallery): exactly the docked
 * subheader capsule (`--sc-dock-w`, styles.scss), not the wider page frame.
 *
 * The routed page root may not set max-width / margins (One page frame), so the
 * width comes from the frame's own track class: the host carries
 * `sc-track-page sc-track-dock`, and this rule narrows that one track to the
 * subheader width. `:host-context(.sc-frame).sc-track-dock` out-ranks the global
 * `.sc-frame > .sc-track-page` (three classes against two), whatever the
 * stylesheet order. Centring stays with the frame (`justify-self: center`).
 *
 * Only inside that frame. Without the shell beta the page sits in the shell's
 * `.content`, which carries the gutter itself: the width would take it off a
 * second time and leave the page narrow and off centre.
 *
 * Bottom clearance: these are cinematic routes, so the shell footer is the stage
 * footer (`.sf-stage`, footer.component.ts) and pulls itself up by
 * `--sc-footer-h` over the end of the page. A list subpage scrolls on below the
 * first view, so its last row (the news stream's "N more" button) sat under the
 * footer's centred area links (admin feedback #316). The page therefore ends
 * with the footer's height plus a gap, and the footer lands below the last row.
 */
export const DOCK_WIDTH_STYLE = `
  :host-context(.sc-frame).sc-track-dock {
    width: var(--sc-dock-w, min(100% - 2 * var(--sc-page-gutter), var(--sc-page-max)));
  }
  :host(.sc-track-dock.sc-track-page) {
    padding-block-end: calc(var(--sc-footer-h) + var(--sc-space-5));
  }
  /* Phones: the subheader is the thumb bar, not a capsule under the beta chip - the chip lane
     (a 72px margin per side) would squeeze the page to ~230px. Normal page gutter instead. */
  @media (max-width: 720px) {
    :host-context(.sc-frame).sc-track-dock {
      width: min(100% - 2 * var(--sc-page-gutter), var(--sc-content-max));
    }
  }
`;

/** Host classes for a page that sits in the page frame at subheader width. */
export const DOCK_HOST_CLASS = 'sc-track-page sc-track-dock';
