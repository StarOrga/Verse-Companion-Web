/**
 * What the blocks of HQ Start share (Next-step card, Storage and Plan columns, statistics banner): the small caps
 * kicker with its icon, the stroked icon, the "… ›" link at a block's end and the frame of a column. Values from the
 * approved mock (concept 20261129-0440, round 5 `assets/05/design.css`, `.b-` rules): tokens only, radius 4/8,
 * text >= 13px, 4px steps.
 */
export const HQ_START_BLOCK_STYLES = `
  .ico { flex: 0 0 auto; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  .kicker { display: inline-flex; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; color: var(--sc-accent); font: 600 0.8125rem / 1 var(--sc-font-display); letter-spacing: 0.18em; text-transform: uppercase; }
  .warn { color: var(--sc-warning); }
  .err { color: var(--sc-danger); }
  /* ds-new: frame of a Start block (lit top line fading down, the "Lichtkante" of the old tiles as a quiet card). */
  .frame {
    border: 1px solid var(--sc-border); border-top-color: color-mix(in srgb, var(--sc-accent) 60%, transparent); border-radius: 4px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 9%, transparent), transparent 72%), color-mix(in srgb, var(--sc-bg-0) 72%, transparent);
    color: var(--sc-fg-1);
  }
  .more { color: var(--sc-accent); font-size: 0.875rem; text-decoration: none; white-space: nowrap; }
  a.more:hover { text-decoration: underline; text-underline-offset: 3px; }
  a.more:focus-visible, .retry:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
  .retry { padding: 0; border: 0; background: none; color: var(--sc-accent); font: inherit; cursor: pointer; }
  .retry:hover { text-decoration: underline; text-underline-offset: 3px; }
  @media (pointer: coarse) { a.more, .retry { display: inline-flex; align-items: center; min-height: 48px; } }
`;
