import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { VersePoint } from '../../data/verse.models';
import { skyFigure } from './briefing.model';

/** Seconds between two stars of the build-up (7 stars → ~1.4 s in all). */
export const SKY_STEP_S = 0.16;

/**
 * The current patch's constellation (itself the star-map link), drawn with
 * the star map's own glyphs (sc-starmap-mini, the explorer emblem the flight
 * lands on — same slots, sizes and colours): lit stars (white core, spikes, a
 * slowly breathing accent halo) and open stars as dim cores. Edges are solid
 * between two lit stars and dashed wherever the figure is still incomplete.
 * No "next" star here — that guidance lives on the star map. Decorative: the
 * surrounding anchor carries the count in words.
 *
 * Rendered only once the real figure is known, it builds itself up: the stars
 * appear one after another, each edge draws in (lit) or fades in (dashed)
 * right after the star it leads to. Held by the stage's pause
 * (--sc-brief-play); reduced motion shows the final figure.
 */
@Component({
  selector: 'sc-briefing-sky',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="-8 -8 116 116" aria-hidden="true" focusable="false">
      @for (l of figure().lines; track $index) {
        <line [class]="'ln ' + l.state" [attr.pathLength]="l.state === 'lit' ? 1 : null" [style.--d]="lineDelay($index)" [style.--i]="$index"
              [attr.x1]="l.x1" [attr.y1]="l.y1" [attr.x2]="l.x2" [attr.y2]="l.y2" />
      }
      @for (s of figure().stars; track s.i) {
        <g [class]="'st ' + s.state" [attr.transform]="'translate(' + s.x + ' ' + s.y + ')'" [style.--ph]="s.phase + 's'" [style.--si]="s.i">
          <g class="in" [style.--d]="starDelay(s.i)">
            @if (s.state === 'lit') {
              <circle class="h" r="9" />
              <path class="spk" d="M0-13L1 0 0 13-1 0zM-13 0L0 1 13 0 0-1z" />
              <circle class="c" r="3.6" />
            } @else {
              <circle class="c" r="3" />
            }
          </g>
        </g>
      }
    </svg>
  `,
  styles: [
    `
      /* The star map's own palette, pinned: whatever tints the stage around it (the sun's warm
         light, a world's colour), the miniature stays the star map's white/blue. */
      :host { display: block; isolation: isolate; --sky-a: var(--sc-accent, #52c1e6); color-scheme: dark; }
      svg { display: block; width: 100%; height: 100%; overflow: visible; }
      .ln { fill: none; stroke-linecap: round; }
      /* Glyphs 1:1 the star map's (sc-starmap-mini, the explorer's head emblem the flight lands on):
         solid accent edge between two lit stars, dashed elsewhere; lit = white core, spikes, accent halo;
         open = a dim filled core. */
      .ln.lit { stroke: var(--sky-a); stroke-width: 1.6; }
      .ln.open { stroke: color-mix(in srgb, var(--sky-a) 45%, transparent); stroke-width: 1.2; stroke-dasharray: 3 4; }
      .h { fill: var(--sky-a); opacity: 0.5; filter: blur(3px); }
      .lit .h { animation: glow 5s ease-in-out calc(var(--ph) * -1) infinite; animation-play-state: var(--sc-brief-play, running); }
      .spk { fill: #fff; opacity: 0.85; }
      .lit .c { fill: #fff; }
      .off .c { fill: color-mix(in srgb, var(--sc-fg-1) 45%, transparent); }
      /* build-up: stars pop in one by one, edges follow the star they lead to;
         scaled by the stage's --k, so a repeat visit in the session builds up fast */
      .in { transform-origin: 0 0; animation: star-in calc(0.45s * var(--k, 1)) cubic-bezier(0.2, 0.7, 0.2, 1) calc(var(--intro-d, 0s) + var(--d) * var(--k, 1)) both;
        animation-play-state: var(--sc-brief-play, running); }
      .ln { animation: line-in calc(0.5s * var(--k, 1)) ease-out calc(var(--intro-d, 0s) + var(--d) * var(--k, 1)) both; animation-play-state: var(--sc-brief-play, running); }
      .ln.lit { stroke-dasharray: 1; animation-name: line-draw; }
      @keyframes star-in { from { opacity: 0; transform: scale(0.2); } to { opacity: 1; transform: none; } }
      @keyframes line-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
      @keyframes line-in { from { opacity: 0; } }
      @keyframes glow { 0%, 100% { opacity: 0.4; } 50% { opacity: 0.58; } }
      /* Hub hover (the surrounding star-map link, #493): it only ADDS - the stars twinkle, the lines
         brighten, the figure grows and glows - in the star map's own white/blue. It never swaps the
         build-up animations of .in / .ln: a new animation-name on hover (and the build-up's return on
         leave or when the idle hint ends) replays from its hidden first frame (stars at opacity 0,
         lines undrawn, each on its own delay), so the figure blinked out for a moment. */
      svg { transition: scale 0.3s ease, filter 0.3s ease; }
      .ln { transition: stroke 0.3s ease, stroke-width 0.3s ease; }
      .spk { transform-box: fill-box; transform-origin: center; }
      :host-context(.const-l:hover) svg, :host-context(.const-l:focus-visible) svg { scale: 1.06; filter: brightness(1.3); }
      :host-context(.const-l:hover) .ln.lit, :host-context(.const-l:focus-visible) .ln.lit {
        stroke: color-mix(in srgb, var(--sky-a) 55%, #fff); stroke-width: 2; }
      :host-context(.const-l:hover) .ln.open, :host-context(.const-l:focus-visible) .ln.open {
        stroke: color-mix(in srgb, var(--sky-a) 80%, transparent); }
      :host-context(.const-l:hover) .lit .spk, :host-context(.const-l:focus-visible) .lit .spk {
        animation: twinkle 1.6s ease-in-out calc(var(--si) * 0.23s) infinite; }
      /* Idle hint: the figure glimmers once (on the svg, so the build-up stays untouched). */
      :host-context(.const-l.idle) svg { animation: glim 2.4s ease-in-out 0.4s 1; }
      @keyframes twinkle { 0%, 100% { opacity: 0.85; transform: none; } 50% { opacity: 1; transform: scale(1.5); } }
      @keyframes glim { 50% { filter: brightness(1.4) drop-shadow(0 0 3px var(--sky-a)); } }
      @media (prefers-reduced-motion: reduce) {
        .lit .h, .in, .ln { animation: none; }
        svg, .ln { transition: none; }
        :host-context(.const-l) svg, :host-context(.const-l) .spk { animation: none !important; }
      }
    `,
  ],
})
export class BriefingSkyComponent {
  readonly points = input<readonly VersePoint[] | null | undefined>(null);
  readonly lit = input(0);
  /** The star map's placement (see `explorerLit`); null → symmetric order by `lit`. */
  readonly litSet = input<ReadonlySet<number> | null>(null);
  readonly figure = computed(() => skyFigure(this.points(), this.lit(), this.litSet()));

  /** Star `i` appears at this offset into the build-up. */
  starDelay(i: number): string {
    return `${(i * SKY_STEP_S).toFixed(2)}s`;
  }

  /** Edge `k` runs from star k to star k+1 (the last closes back to star 0): it follows its end star. */
  lineDelay(k: number): string {
    const end = Math.min(k + 1, this.figure().stars.length - 1);
    return `${(end * SKY_STEP_S + 0.15).toFixed(2)}s`;
  }
}
