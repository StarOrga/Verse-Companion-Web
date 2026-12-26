import { HQ_PLATE_STYLES } from '../ui/hq-material';

/**
 * What the blocks of HQ Start share (Next-step card, Storage and Plan columns, statistics banner): the small caps
 * kicker with its icon, the stroked icon, the "… ›" link at a block's end and the frame of a column (the HQ plate). Values from the
 * approved mock (concept 20261129-0440, round 5 `assets/05/design.css`, `.b-` rules): tokens only, radius 4/8,
 * text >= 13px, 4px steps.
 */
export const HQ_START_BLOCK_STYLES = `
  ${HQ_PLATE_STYLES}
  .warn { color: var(--sc-warning); }
  .err { color: var(--sc-danger); }
  .more { color: var(--sc-accent); font-size: 0.875rem; text-decoration: none; white-space: nowrap; }
  a.more:hover { text-decoration: underline; text-underline-offset: 3px; }
  a.more:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
  @media (pointer: coarse) { a.more { display: inline-flex; align-items: center; min-height: 48px; } }
`;
