import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';

/**
 * #409 — the Analyse cards follow the loadout blocks they describe.
 *
 * The classic ship page used to stick the whole Analyse column under the KPI
 * strip, so Offensive, Verteidigung and Schiff rode along as one block while
 * the loadout beside them scrolled on: the shield generators were long on
 * screen while the column still showed weapons, and the ship card sat
 * nowhere near Antrieb & Systeme. Each card now has a range in the loadout:
 *
 *   Offensive    from the column top until the next card's block (the
 *                missiles end) — it stays pinned under the strip meanwhile;
 *   Verteidigung from the first defence block (Schildgeneratoren);
 *   Schiff       from Antrieb & Systeme to the column end.
 *
 * #459 — the pinning is native `position: sticky`. Each slot is a rail that
 * spans its card's range; the card inside it (`.an-stick`) sticks under the
 * strip and stops at the rail's end, all on the compositor. The rails depend
 * on the layout only, never on the scroll position, so nothing is written
 * while the page scrolls. (The cards used to be moved with a relative `top`
 * per scroll frame; that write landed a frame after the compositor had
 * already scrolled them, so a pinned card wobbled along with the page.)
 * A card taller than its range pushes the next rail down; that card then
 * sticks a little below its block instead of being lifted onto it.
 */

/** Which loadout blocks (`data-sec` of a top-level `.mod-sec`) anchor which card. */
export const ANALYSIS_ANCHOR_BLOCKS: Readonly<Record<string, readonly string[]>> = {
  offense: ['weapons', 'remoteTurrets', 'mannedTurrets', 'missiles'],
  defense: ['shields', 'countermeasures'],
  ship: ['systems', 'powerPlants', 'quantum', 'coolers', 'radar', 'lifeSupport', 'structure'],
};

/** One Analyse card, measured in column-local px (column top = 0). */
export interface SyncCard {
  /** Where the card sits in normal flow (only the first card's is used). */
  natural: number;
  height: number;
  /** Top of the loadout block it belongs to, or null (then it just follows). */
  anchor: number | null;
}

/** One card's rail and stick offset, column-local px. */
export interface SyncRail {
  /** Top of the rail = the card's highest position. */
  top: number;
  /** Rail height = range the card may travel in (≥ the card's height). */
  height: number;
  /** Extra px below the stick line: an un-anchored card rides under the one above. */
  stickOffset: number;
  /** Height of the cards from this one to the end of its group (bottom parking for tall cards). */
  groupRest: number;
}

/** True when the cards fit beside the loadout at all — otherwise the old sticky column stays. */
export function canSyncAnalysis(cards: readonly SyncCard[], columnHeight: number, gap: number): boolean {
  if (cards.length === 0) return false;
  const total = cards.reduce((sum, c) => sum + c.height, 0) + gap * (cards.length - 1);
  return cards[0].natural + total <= columnHeight;
}

/**
 * Anchors must run down the column in card order; one that would put a card
 * above its predecessor's anchor (a mission lens that orders shields before
 * weapons, say) is dropped, so that card simply follows the one above.
 */
export function monotonicAnchors(anchors: readonly (number | null)[]): (number | null)[] {
  let last = -Infinity;
  return anchors.map((a) => {
    if (a === null || a < last) return null;
    last = a;
    return a;
  });
}

/**
 * The rails for the cards — pure layout, independent of the scroll position.
 * A group is an anchored card (or the first) plus the un-anchored cards after
 * it; a group's cards stick stacked and its rails end where the next group
 * starts. Assumes `canSyncAnalysis` holds.
 */
export function analysisRails(cards: readonly SyncCard[], columnHeight: number, gap: number): SyncRail[] {
  const n = cards.length;
  const tops: number[] = [];
  for (let i = 0; i < n; i++) {
    const follow = i === 0 ? cards[0].natural : tops[i - 1] + cards[i - 1].height + gap;
    const anchor = i === 0 ? null : cards[i].anchor;
    tops.push(anchor === null ? follow : Math.max(anchor, follow));
  }
  // Never past the column end: walk back up from the bottom.
  let floor = columnHeight;
  for (let i = n - 1; i >= 0; i--) {
    tops[i] = Math.min(tops[i], floor - cards[i].height);
    floor = tops[i] - gap;
  }
  const isHead = (i: number) => i === 0 || cards[i].anchor !== null;
  return cards.map((c, i) => {
    // Lowest bottom: the next group's top, minus room for the rest of this group.
    let room = 0;
    let end = columnHeight;
    for (let j = i + 1; j < n; j++) {
      if (isHead(j)) { end = tops[j] - gap; break; }
      room += cards[j].height + gap;
    }
    end -= room;
    let stickOffset = 0;
    for (let j = i; j > 0 && !isHead(j); j--) stickOffset += cards[j - 1].height + gap;
    let groupRest = c.height;
    for (let j = i + 1; j < n && !isHead(j); j++) groupRest += gap + cards[j].height;
    const top = Math.round(tops[i]);
    return { top, height: Math.max(c.height, Math.round(end) - top), stickOffset, groupRest };
  });
}

const GAP = 12;
const VIEW_MARGIN = 16;

/**
 * Lays the rails out on the Analyse column. The host is the column; its
 * rails are `:scope > [data-an-anchor]` slots, each holding one `.an-stick`
 * card; the loadout is the sibling `.col-loadout`. Only active in the
 * two-column desktop layout; anywhere else (single column, phones, a column
 * that would not fit) it removes every trace and the CSS sticky column
 * applies as before. It runs on layout changes only, never on scroll.
 */
@Directive({ selector: '[scAnalysisScrollSync]', standalone: true })
export class AnalysisScrollSyncDirective {
  private readonly host = inject(ElementRef<HTMLElement>);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') return;
      const col = this.host.nativeElement as HTMLElement;
      const wide = window.matchMedia('(min-width: 1101px)');
      let frame = 0;
      let synced = false;
      let observed = new Set<Element>();

      const slots = () => Array.from(col.querySelectorAll<HTMLElement>(':scope > [data-an-anchor]'));
      const stickOf = (slot: HTMLElement) => slot.querySelector<HTMLElement>(':scope > .an-stick') ?? slot;
      const loadout = () => col.parentElement?.querySelector<HTMLElement>(':scope > .col-loadout') ?? null;

      const clear = () => {
        for (const s of slots()) {
          s.style.removeProperty('margin-top');
          s.style.removeProperty('height');
          stickOf(s).style.removeProperty('top');
        }
      };
      const reset = () => {
        if (!synced) return;
        synced = false;
        col.classList.remove('an-synced');
        clear();
      };

      const run = () => {
        frame = 0;
        const lo = loadout();
        const slotEls = slots();
        const single = col.parentElement?.classList.contains('single') ?? true;
        if (!wide.matches || single || !lo || slotEls.length === 0) return reset();
        const blocks = Array.from(lo.querySelectorAll<HTMLElement>('.layout > .mod-sec[data-sec]'));
        const stickEls = slotEls.map(stickOf);
        observe([lo, ...blocks, ...stickEls]);

        if (!synced) {
          // The column changes from sticky to a full-height row first; measure
          // again on the next frame, from the layout the rails apply to.
          synced = true;
          col.classList.add('an-synced');
          return schedule();
        }

        const colRect = col.getBoundingClientRect();
        const anchorOf = (key: string | undefined): number | null => {
          const set = key ? ANALYSIS_ANCHOR_BLOCKS[key] : undefined;
          if (!set) return null;
          let top: number | null = null;
          for (const b of blocks) {
            if (!set.includes(b.dataset['sec'] ?? '')) continue;
            const t = b.getBoundingClientRect().top - colRect.top;
            top = top === null ? t : Math.min(top, t);
          }
          return top;
        };
        // The first card already shares its top line with the first block (#408).
        const anchors = monotonicAnchors(slotEls.map((el, i) => (i === 0 ? null : anchorOf(el.dataset['anAnchor']))));
        // The first rail keeps its CSS margin, so where it sits is its natural top.
        const cards: SyncCard[] = slotEls.map((el, i) => ({
          natural: i === 0 ? el.getBoundingClientRect().top - colRect.top : 0,
          height: stickEls[i].offsetHeight,
          anchor: anchors[i],
        }));
        const columnHeight = lo.getBoundingClientRect().height;
        if (!canSyncAnalysis(cards, columnHeight, GAP)) return reset();

        const rails = analysisRails(cards, columnHeight, GAP);
        let prevBottom = 0;
        slotEls.forEach((el, i) => {
          const r = rails[i];
          if (i === 0) prevBottom = cards[0].natural;
          set(el, 'margin-top', i === 0 ? '' : `${r.top - prevBottom}px`);
          set(el, 'height', `${r.height}px`);
          prevBottom = r.top + r.height;
          // Under the strip (plus the cards riding above it in its group); a
          // group taller than the viewport parks its bottom at the edge.
          set(stickEls[i], 'top',
            `min(calc(var(--_stick-top, 0px) + ${r.stickOffset}px), calc(100dvh - ${r.groupRest + VIEW_MARGIN}px))`);
        });
      };

      const set = (el: HTMLElement, prop: string, v: string) => {
        if (el.style.getPropertyValue(prop) === v) return;
        if (v) el.style.setProperty(prop, v);
        else el.style.removeProperty(prop);
      };
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(run);
      };
      const ro = new ResizeObserver(schedule);
      const observe = (els: Element[]) => {
        const next = new Set(els);
        for (const el of observed) if (!next.has(el)) ro.unobserve(el);
        for (const el of next) if (!observed.has(el)) ro.observe(el);
        observed = next;
      };
      const mo = new MutationObserver(schedule);
      mo.observe(col, { childList: true });

      window.addEventListener('resize', schedule, { passive: true });
      wide.addEventListener('change', schedule);
      schedule();

      destroyRef.onDestroy(() => {
        if (frame) cancelAnimationFrame(frame);
        ro.disconnect();
        mo.disconnect();
        window.removeEventListener('resize', schedule);
        wide.removeEventListener('change', schedule);
        reset();
      });
    });
  }
}
