import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';
import { BetaService } from '../../core/beta.service';
import { ShellChromeService } from './shell-chrome.service';

/** Fired on window when a hero moved its slot: the bar re-places its staged field. */
export const STAGE_SLOT_MOVED = 'sc-stage-slot-moved';
/**
 * Share of the viewport height where the staged field's top stands — one height for
 * every main page (Verse, Codex, HQ, admin hub). Was 41 % (concept r8 `dockmove`);
 * raised to the Codex landing's 30 % so the hologram gets its room and every hero
 * stands at the same spot.
 */
export const STAGE_FIELD_TOP = 0.3;
/**
 * The hero never climbs more than this over its natural place (short viewports).
 * 280 since the slot moved up to 30 %: the Verse hero needs ~210 px on full HD.
 */
const MAX_LIFT_PX = 280;
/** Settling passes per change: a hero centred by its parent moves by a fraction of its margin. */
const MAX_PASSES = 6;

/**
 * Lowest shift (px) that keeps `el` below the header, or null where the slot target rules (desktop).
 * Only phones and compact landscape: there the 30 % target would climb into the nav.
 */
function headerFloor(el: HTMLElement, cur: number): number | null {
  const root = document.documentElement;
  if (!root.hasAttribute('data-sc-compact') && !root.hasAttribute('data-sc-phone')) return null;
  const header = document.querySelector('sc-main-header');
  if (!header) return null;
  const headerBottom = header.getBoundingClientRect().bottom;
  const top = el.getBoundingClientRect().top + window.scrollY;
  return Math.ceil(cur + headerBottom + 6 - top);
}

/** Document y the stage slot's top aims at, the same on every main page. */
export function stageSlotTarget(viewportHeight: number, top: number = STAGE_FIELD_TOP): number {
  return Math.round(viewportHeight * top);
}

/**
 * The hero block of a main page (eyebrow · one h1 · stage slot), beta shell only
 * (concept r1 "same spot", r8 stage). Verse, Codex, HQ and the admin hub differ
 * above their hero, so the block shifts itself (margin-top, `--_hero-shift`) until
 * its `[scStageSearch]` slot stands at {@link stageSlotTarget}: the staged field sits
 * at the same spot on every main page, and a main → main switch or Back/Forward
 * never moves it. The block fades with its title when the field docks (styles.scss).
 */
@Directive({
  selector: '[scStageHero]',
  standalone: true,
  host: {
    '[attr.data-stage-hero]': "on() ? '' : null",
    // align() writes the margin and measures again at once. Reduced motion gives every element a
    // 0.01 ms transition (styles.scss): the old margin was still measured, each pass added the
    // whole correction once more, and the page jumped up and down without end.
    '[style.transition-property]': "on() ? 'none' : null",
    // The dock fade (styles.scss) keys on the hero itself: a flip restyles only the hero's
    // subtree, where an html-level state restyled the whole document.
    '[attr.data-hero-docked]': "on() && chrome.stageSearch() === 'docked' ? '' : null",
    '[attr.data-hero-snap]': "on() && chrome.snap() ? '' : null",
  },
})
export class StageHeroDirective {
  readonly on = inject(BetaService).isEnabled('shell');
  protected readonly chrome = inject(ShellChromeService);
  /**
   * Per-page slot height as a fraction of the viewport (default
   * {@link STAGE_FIELD_TOP}). Every main page uses the default today; an override
   * would break "the same spot on every main page".
   */
  readonly top = input<number | null>(null, { alias: 'scStageHeroTop' });

  constructor() {
    const el = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    const destroyRef = inject(DestroyRef);
    let frame = 0;
    // A hero its parent centres moves by a fraction of its margin: settle in a few passes.
    const align = () => {
      frame = 0;
      if (!this.on()) {
        el.style.removeProperty('--_hero-shift');
        return;
      }
      const slot = el.querySelector<HTMLElement>('[data-stage-slot]');
      if (!slot) return;
      let moved = false;
      for (let pass = 0; pass < MAX_PASSES; pass++) {
        const cur = parseFloat(el.style.getPropertyValue('--_hero-shift')) || 0;
        const slotTop = slot.getBoundingClientRect().top + window.scrollY;
        let next = Math.max(-MAX_LIFT_PX, Math.round(cur + stageSlotTarget(window.innerHeight, this.top() ?? STAGE_FIELD_TOP) - slotTop));
        // A short viewport (phone on its side) must not lift the block under the header: it keeps
        // its top at or below the header's bottom edge, the slot then stands lower than the target.
        const floor = headerFloor(el, cur);
        if (floor !== null) next = Math.max(next, floor);
        if (Math.abs(next - cur) < 1) break;
        el.style.setProperty('--_hero-shift', `${next}px`);
        moved = true;
      }
      if (moved) window.dispatchEvent(new Event(STAGE_SLOT_MOVED));
    };
    // Later changes are measured one frame later: a write inside a ResizeObserver callback would loop it.
    function schedule(): void {
      if (!frame) frame = requestAnimationFrame(align);
    }
    afterNextRender(() => {
      if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
      // The first alignment before the first paint: the page never shows its slot elsewhere,
      // so the field (which stays put on a main → main switch) never sees it move.
      align();
      // The route entrance (a short rise) and late data around the hero settle within ~3 s;
      // a page growing above the hero moves it without resizing it, so the body is watched too.
      const lates = [650, 1500, 3000].map((ms) => setTimeout(() => schedule(), ms));
      const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());
      ro?.observe(el);
      ro?.observe(document.body);
      const onResize = () => schedule();
      window.addEventListener('resize', onResize, { passive: true });
      destroyRef.onDestroy(() => {
        lates.forEach(clearTimeout);
        ro?.disconnect();
        window.removeEventListener('resize', onResize);
        if (frame) cancelAnimationFrame(frame);
      });
    });
  }
}
