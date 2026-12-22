import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Where the outpost stands inside its picture (`/img/verse/hq-outpost.webp`), as shares of the picture. */
export const HQ_ART = {
  /** Pixel size of the picture. */
  w: 1400,
  h: 700,
  /** The point on the ground that sits on the planet's limb. */
  base: [0.5241, 0.8452],
  /** The lamp on top of the comm tower. */
  beacon: [0.7619, 0.0252],
} as const;
/**
 * Width of the picture as a share of the outpost's box (`.hqst`, 9 vw wide): 8.7 vw on phones (shown twice as large there), 12 vw from
 * 721 px up (--hq-art scales the picture around its ground point). At that size the
 * outpost stays within 30 % of the average size of the clickable symbols (planets, star map, station).
 */
const ART_WIDTH = 0.97;
/** How far the picture's ground sinks into the limb, in percent of the box height. */
const SINK = 3;

/**
 * The HQ outpost on the planet's right limb (the scene's `.hqst`). Concept
 * 20261220-1505 "HQ-Symbol neu denken": four drawn versions read as a junior's
 * icon next to the rendered planets, so the outpost is a rendered picture of an
 * own 3D model — a wide landing pad with a ship on the left, a small freight
 * lift with its lit door in the middle, the outpost module on stilts and the
 * container yard on the right, slim light pylons and the comm tower behind.
 * The picture is taken almost level, so its ground runs along the limb's
 * tangent (the box is tilted 17.5deg by the scene) and is bent to the planet's
 * radius, so both ends meet the curve. The tower lamp blinks; the lights on the
 * ground around it are the planet's own.
 * ds-ok: an illustration with its own lamp colour (aviation red), not UI chrome.
 * Purely decorative (aria-hidden) — the HQ beacon anchor carries the name.
 */
@Component({
  selector: 'sc-briefing-hq-base',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <div class="art"><img class="post" src="/img/verse/hq-outpost.webp" alt="" [attr.width]="art.w" [attr.height]="art.h" decoding="async" draggable="false" [style.width.%]="place.width" [style.left.%]="place.left" [style.bottom.%]="place.bottom" />
    <i class="lamp" [style.left.%]="place.lampLeft" [style.bottom.%]="place.lampBottom"></i></div>
  `,
  styles: `
    :host { display: block; position: relative; width: 100%; height: 100%; }
    .art { position: absolute; inset: 0; transform-origin: 50% 100%; scale: var(--hq-art, 1.375); }
    @media (max-width: 720px) { .art { --hq-art: 1; } }
    .post { position: absolute; display: block; height: auto; max-width: none; pointer-events: none; user-select: none; }
    .lamp { position: absolute; width: max(2px, 2.4cqw); aspect-ratio: 1; border-radius: 50%; translate: -50% 50%; background: #ff6a55;
      box-shadow: 0 0 5.5cqw 1.3cqw rgba(255, 106, 85, 0.75);
      animation: hb-lamp 2.4s steps(1, end) infinite; animation-play-state: var(--sc-brief-play, running); }
    @keyframes hb-lamp { 0% { opacity: 1; } 18% { opacity: 0.15; } }
    @media (prefers-reduced-motion: reduce) { .lamp { animation: none; } }
  `,
})
export class BriefingHqBaseComponent {
  readonly art = HQ_ART;
  /** The picture's place in the 2 : 1 box: its base point on the box's bottom centre, sunk a little into the limb. */
  readonly place = (() => {
    const width = ART_WIDTH * 100;
    const height = width * (HQ_ART.h / HQ_ART.w) * 2; // percent of the box height
    return {
      width,
      left: 50 - HQ_ART.base[0] * width,
      bottom: -(1 - HQ_ART.base[1]) * height - SINK,
      lampLeft: 50 + (HQ_ART.beacon[0] - HQ_ART.base[0]) * width,
      lampBottom: (HQ_ART.base[1] - HQ_ART.beacon[1]) * height - SINK,
    };
  })();
}
