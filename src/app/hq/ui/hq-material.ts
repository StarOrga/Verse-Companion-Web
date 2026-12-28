/**
 * The one surface of the HQ (HQ deck, 2026-12): what a panel, a kicker and a figure look like on Start, Storage, Now,
 * Plan and Stats. A panel is a plate of dark glass lit from above: a bright top edge that fades to its sides, a cool
 * wash below it, an inner line that catches the light and a soft contact shadow. No blur, no animation: it costs one
 * paint. Tokens only; radius 8 for a panel, 4 inside one.
 *
 * ds-new: HQ plate (`.plate`, `.plate-in`), the "Lichtkante" of the Start blocks for every HQ page (StarUI candidate
 * once the app's Headquarters view carries it too).
 */
export const HQ_PLATE_STYLES = `
  .plate {
    --_deep: color-mix(in srgb, var(--surface-canvas) 52%, black);
    position: relative; min-width: 0; box-sizing: border-box; border: 1px solid color-mix(in srgb, var(--sc-accent) 15%, transparent); border-radius: 8px; color: var(--sc-fg-1);
    background:
      radial-gradient(110% 120px at 40% 0, color-mix(in srgb, var(--sc-accent) 13%, transparent), transparent 100%),
      linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 5%, var(--_deep)), color-mix(in srgb, var(--_deep) 88%, transparent) 80%);
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--sc-fg-0) 5%, transparent), 0 16px 32px -24px rgb(0 0 0 / 0.9);
  }
  /* The lit edge: a hairline on the top border, brightest left of the middle. */
  .plate::before {
    content: ''; position: absolute; inset: -1px 8px auto; height: 1px; pointer-events: none;
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--sc-accent) 90%, var(--sc-fg-0)) 28%, color-mix(in srgb, var(--sc-accent) 45%, transparent) 70%, transparent);
  }
  a.plate { text-decoration: none; transition: border-color 160ms ease; }
  a.plate:hover { border-color: color-mix(in srgb, var(--sc-accent) 55%, transparent); }
  a.plate:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
  /* A field inside a plate: sunk, not raised (never a second card in a card). */
  .plate-in { border-radius: 4px; background: color-mix(in srgb, var(--sc-accent) 6%, transparent); box-shadow: inset 0 1px 0 rgb(0 0 0 / 0.35); }
  .kicker { display: inline-flex; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; color: var(--sc-accent); font: 600 0.8125rem / 1 var(--sc-font-display); letter-spacing: 0.18em; text-transform: uppercase; }
  .ico { flex: 0 0 auto; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
`;

/**
 * The darker glass of the HQ pages as the two surface tokens: set on the page frame, every panel, field and popup below
 * it that reads `--sc-bg-0` / `--sc-bg-1` sits on the same material, without a second set of rules per component.
 * ds-ok: HQ surfaces are deeper than the app's canvas, so the planet and the figures carry the light.
 */
export const HQ_SURFACE_STYLES = `
  :host {
    --sc-bg-0: color-mix(in srgb, var(--surface-canvas) 42%, black);
    --sc-bg-1: color-mix(in srgb, var(--sc-accent) 5%, color-mix(in srgb, var(--surface-canvas) 62%, black));
    --sc-border: color-mix(in srgb, var(--sc-accent) 17%, transparent);
  }
`;
