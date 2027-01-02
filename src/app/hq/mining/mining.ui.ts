import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Pipe,
  PipeTransform,
  afterNextRender,
  computed,
  inject,
  input,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { BetaService } from '../../core/beta.service';
import { LocaleService } from '../../core/locale/locale.service';
import { DataAgeComponent } from '../../shared/data-age/data-age.component';
import { ShellChromeService } from '../../shell/fusion-bar/shell-chrome.service';
import { MaterialPrice, WorkOrderPricesService } from './data/work-order-prices.service';
import { REFERENCE_GROUPS, ReferenceGroupId } from './data/work-order-reference';
import { WorkOrderKind, WorkOrderStatus } from './data/work-order.types';

/**
 * UI helpers of the crew work order pages (Crew-Auftraege): number format, kind glyph, status pill, the dated
 * note of the reference list, the price source and the page wiring into the HQ frame.
 */

/** A number in the reader's format (Intl, follows the app language/region). Impure: re-reads the locale signal. */
@Pipe({ name: 'mpNum', standalone: true, pure: false })
export class MiningNumberPipe implements PipeTransform {
  private readonly locale = inject(LocaleService);
  private cache: { loc: string; fmt: Intl.NumberFormat; digits: number } | null = null;

  transform(value: number | null | undefined, digits = 0): string {
    if (value == null || !Number.isFinite(value)) return '–';
    const loc = this.locale.intlLocale();
    if (!this.cache || this.cache.loc !== loc || this.cache.digits !== digits) {
      this.cache = { loc, digits, fmt: new Intl.NumberFormat(loc, { maximumFractionDigits: digits, minimumFractionDigits: 0 }) };
    }
    return this.cache.fmt.format(value);
  }
}

/** One 20px line glyph per work-order kind (ship laser, ROC, hand tool, salvage claw). Decorative. */
@Component({
  selector: 'sc-mining-kind-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      @switch (kind()) {
        @case ('ship') {
          <path d="M3 14l6-3 3-6 3 6 6 3-9 2z" />
          <path d="M12 16v5M9 21h6" />
        }
        @case ('roc') {
          <rect x="4" y="9" width="12" height="7" rx="2" />
          <circle cx="7" cy="18" r="2" /><circle cx="13" cy="18" r="2" />
          <path d="M16 11l5-3" />
        }
        @case ('fps') {
          <path d="M5 19l8-8" /><path d="M11 9l4-4 4 4-4 4z" />
          <path d="M4 20l2-2" />
        }
        @default {
          <path d="M4 7h16l-2 12H6z" /><path d="M9 7V4h6v3" /><path d="M9 12l6 4M15 12l-6 4" />
        }
      }
    </svg>
  `,
  styles: [`
    :host { display: inline-grid; place-items: center; width: 36px; height: 36px; flex: none;
      border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-2); color: var(--sc-accent); }
    svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  `],
})
export class MiningKindIconComponent {
  readonly kind = input.required<WorkOrderKind>();
}

/** Status pill. Colour follows the step: running = accent, ready/sold = warning (needs you), paid = success. */
@Component({
  selector: 'sc-mining-status',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="pill" [attr.data-status]="status()">{{ 'mining.status.' + status() | translate }}</span>`,
  styles: [`
    .pill { display: inline-flex; align-items: center; gap: 8px; padding: 0 12px; border-radius: 999px;
      border: 1px solid currentColor; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); line-height: 1.6; white-space: nowrap; color: var(--sc-fg-1); }
    /* ds-ok: 6px status dot, a non-text mark inside the pill. */
    .pill::before { content: ''; width: 6px; height: 6px; border-radius: 999px; background: currentColor; }
    [data-status='refining'], [data-status='collected'] { color: var(--sc-accent); }
    [data-status='ready'], [data-status='sold'] { color: var(--sc-warning); }
    [data-status='paid'] { color: var(--sc-success); }
  `],
})
export class MiningStatusComponent {
  readonly status = input.required<WorkOrderStatus>();
}

/**
 * The one quiet note per block that says where an estimate comes from: the stand of the maintained list, as the
 * same line as everywhere, and its source in a sentence.
 */
@Component({
  selector: 'sc-mining-ref-note',
  standalone: true,
  imports: [TranslatePipe, DataAgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // ds-new: dated-source note — a quiet dashed-left line that marks numbers from a maintained list; StarUI has no
  // "provisional data" marker yet.
  template: `<p class="note" [class.unverified]="info().trust === 'unverified'">@if (info().stand; as s) {<sc-data-age [version]="s.patch" [at]="info().asOf" [source]="s.source" explain />&ngsp;}{{ info().sourceKey | translate }}</p>`,
  styles: [`
    :host { display: block; }
    .note { margin: 0; padding-left: 8px; border-left: 2px dashed var(--sc-border); color: var(--sc-fg-2);
      font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .note.unverified { border-left-color: var(--sc-warning); }
  `],
})
export class MiningRefNoteComponent {
  readonly group = input.required<ReferenceGroupId>();
  protected readonly info = computed(() => REFERENCE_GROUPS[this.group()]);
}

/**
 * Where the price of one material comes from right now: `live` from a terminal, `reference` from the maintained list,
 * `loading` = the live prices are still being read, so the list price is a stand-in.
 */
export type PriceKind = 'live' | 'reference' | 'loading';

/** The kind of one price. While the live prices load, a list price reads "loading", never "from the list". */
export function priceKind(p: Pick<MaterialPrice, 'source'>, state: ReturnType<WorkOrderPricesService['state']>): PriceKind {
  return p.source === 'reference' && state === 'loading' ? 'loading' : p.source;
}

/** The stand of one material price, or "loading" while the live prices are being read. */
@Component({
  selector: 'sc-mining-price-age',
  standalone: true,
  imports: [TranslatePipe, DataAgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (kind()) {
      @case ('loading') { {{ 'mining.price.loading' | translate }} }
      @case ('live') { <sc-data-age [at]="price().updatedAt" source="uex" /> }
      @default { {{ 'mining.price.reference' | translate }}: <sc-data-age [version]="list.stand?.patch ?? null" [at]="list.asOf" [source]="list.stand?.source ?? 'community'" /> }
    }
  `,
  host: { '[attr.data-price]': 'kind()' },
  styles: [`
    :host { display: block; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-weight: 400; white-space: normal; }
  `],
})
export class MiningPriceAgeComponent {
  private readonly prices = inject(WorkOrderPricesService);
  readonly price = input.required<MaterialPrice>();
  protected readonly list = REFERENCE_GROUPS.materialPrices;
  protected readonly kind = computed(() => priceKind(this.price(), this.prices.state()));
}

/**
 * Wires a crew work order page into the HQ frame of the beta shell: it reports the stop Planen (so the rail and
 * the phone bar mark Planen and the classic tab row stays away) and keeps the page clear of the left-edge rail, the
 * way `HqPageFrameComponent` does. Without the beta shell the page sits in the classic HQ frame untouched.
 * Call in the constructor; the host's styles use `MINING_HOST_STYLES`.
 */
export function wireMiningPage(): void {
  const shell = inject(BetaService).isEnabled('shell');
  const chrome = inject(ShellChromeService);
  const destroyRef = inject(DestroyRef);
  if (!shell()) return;
  chrome.setHqPage('planen');
  destroyRef.onDestroy(() => {
    if (chrome.hqPage() === 'planen') chrome.setHqPage(null);
  });
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  afterNextRender(() => {
    // Right edge of the HQ rail (HQ_RAIL_CLEAR_PX in hq-page-frame.component.ts): 24px inset, a 36px stop, 12px gap.
    const place = () => host.style.setProperty('--_rail-pad', `${Math.max(0, Math.ceil(72 - host.getBoundingClientRect().left))}px`);
    place();
    window.addEventListener('resize', place, { passive: true });
    destroyRef.onDestroy(() => window.removeEventListener('resize', place));
  });
}

/** Host styles every crew work order page shares (the HQ page frame's: launcher clearance, rail clearance). */
export const MINING_HOST_STYLES = `
  :host { display: block; min-width: 0; padding-bottom: var(--sc-fab-clear-block, 0px); }
  @media (min-width: 1024px) { :host { padding-inline-start: var(--_rail-pad, 0px); } }
  @media (max-width: 1023px) { :host { padding-bottom: var(--sc-space-4, 16px); } }
`;

/** The shared look of the page's cards, section heads and hints. */
export const MINING_SECTION_STYLES = `
  .sec { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; min-width: 0; }
  .sec-h { display: flex; align-items: center; gap: 12px; margin: 0; font-family: var(--sc-font-display); font-size: 1.0625rem; color: var(--sc-fg-0); font-weight: 600; }
  .sub-h { margin: 8px 0 0; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); color: var(--sc-fg-2); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 400; }
  .hint { margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
  .state { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 24px; }
  .state p { margin: 0; }
  .state .s-title { color: var(--sc-fg-0); font-weight: 600; }
  .state.error .s-title { color: var(--sc-danger); }
  .ref-link { color: var(--sc-accent); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); align-self: flex-start; }
  .err { margin: 0; padding: 8px 12px; border-left: 2px solid var(--sc-danger); color: var(--sc-fg-1); background: var(--sc-bg-1); }
  @media (max-width: 720px) { .sec { padding: 12px 16px; } }
`;
