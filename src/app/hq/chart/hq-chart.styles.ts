import { HQ_PLATE_STYLES, HQ_SURFACE_STYLES } from '../ui/hq-material';

/** What every part of the star chart view is made of: the HQ plate and its quiet inner parts. Tokens only. */
export const CHART_STYLES = `${HQ_PLATE_STYLES}
  :host { min-width: 0; }
  .plate { background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 5%, transparent), transparent 90px), color-mix(in srgb, color-mix(in srgb, var(--surface-canvas) 46%, black) 84%, transparent); }
  h2 { margin: 0; color: var(--sc-fg-0); font: 600 1.125rem / 1.2 var(--sc-font-display); letter-spacing: 0.02em; overflow-wrap: anywhere; }
  h3 { margin: 0; color: var(--sc-fg-2); font: 500 0.8125rem / 1.2 var(--sc-font-display); letter-spacing: 0.12em; text-transform: uppercase; }
  p { margin: 0; }
  ul, ol { margin: 0; padding: 0; list-style: none; }
  .quiet { color: var(--sc-fg-2); font-size: 0.875rem; line-height: 1.4; }
  .warn { color: var(--sc-warning); }
  .err { color: var(--sc-danger); }
  .orb { flex: none; display: block; width: 28px; height: 28px; border-radius: 50%; box-shadow: 0 0 10px -3px var(--_air, transparent); }
  .link { display: inline-flex; align-items: center; min-height: 32px; color: var(--sc-accent); font-size: 0.875rem; text-decoration: none; white-space: nowrap; }
  .link:hover { text-decoration: underline; text-underline-offset: 3px; }
  .link:focus-visible { outline: 1px solid transparent; border-radius: 4px; box-shadow: var(--sc-focus-ring); }
  .num { font-variant-numeric: tabular-nums; }
  .scroll { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  @media (pointer: coarse) { .link { min-height: 48px; } }
`;
export { HQ_SURFACE_STYLES };
