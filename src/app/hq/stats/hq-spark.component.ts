import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

export type HqSparkKind = 'bars' | 'signed' | 'mirror';

interface Bar { x: number; y: number; w: number; h: number; down: boolean }

/**
 * The small chart of the Statistik tiles, one mark for every tile: a column per day or week on one baseline.
 * `bars` counts upwards, `signed` puts losses below the line, `mirror` hangs the second series under the first
 * (completed above, lost below). `labels` + `format` turn on the readout: a crosshair with the bucket and its values.
 * The drawing is `aria-hidden`; the tile's text and the detail table carry the numbers.
 */
@Component({
  selector: 'sc-hq-spark',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="hq-bar-up" x1="0" y1="0" x2="0" y2="1"><stop class="hi" offset="0" /><stop class="lo" offset="1" /></linearGradient>
        <linearGradient id="hq-bar-down" x1="0" y1="1" x2="0" y2="0"><stop class="hi two" offset="0" /><stop class="lo two" offset="1" /></linearGradient>
      </defs>
      @if (at() !== null) { <rect class="slot" [attr.x]="at()! * slot()" y="0" [attr.width]="slot()" height="32" /> }
      @for (b of bars(); track $index) {
        <rect class="bar" [class.down]="b.down" [attr.x]="b.x" [attr.y]="b.y" [attr.width]="b.w" [attr.height]="b.h" />
      }
      <line class="base" x1="0" [attr.y1]="zero()" x2="100" [attr.y2]="zero()" />
    </svg>
    @if (read(); as r) {
      <span class="tip" aria-hidden="true" [class.left]="r.left" [style.left.%]="r.x"><b>{{ r.value }}</b>@if (r.value2) { <b class="two">{{ r.value2 }}</b> } {{ r.label }}</span>
    }
  `,
  styles: [
    `
      :host { position: relative; display: block; }
      .spark { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
      .base { stroke: color-mix(in srgb, var(--sc-accent) 38%, transparent); stroke-width: 1; vector-effect: non-scaling-stroke; }
      .bar { fill: url(#hq-bar-up); }
      .hi { stop-color: var(--sc-accent); }
      .lo { stop-color: var(--sc-accent); stop-opacity: 0.32; }
      .two { stop-color: var(--sc-warning); }
      .bar.down { fill: url(#hq-bar-down); }
      .slot { fill: color-mix(in srgb, var(--sc-accent) 14%, transparent); }
      .tip { position: absolute; bottom: calc(100% + 4px); z-index: 2; transform: translateX(-8px); padding: 4px 8px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-0); color: var(--sc-fg-1); font-size: 0.8125rem; line-height: 1.2; white-space: nowrap; pointer-events: none; font-variant-numeric: tabular-nums; }
      .tip.left { transform: translateX(calc(-100% + 8px)); }
      .tip b { margin-right: 4px; color: var(--sc-fg-0); }
      .tip b.two { color: var(--sc-warning); }
    `,
  ],
  host: { '(pointermove)': 'hover($event)', '(pointerleave)': 'at.set(null)' },
})
export class HqSparkComponent {
  readonly values = input.required<readonly number[]>();
  readonly values2 = input<readonly number[] | null>(null);
  readonly kind = input<HqSparkKind>('bars');
  /** One text per bucket; with it the chart answers to the pointer. */
  readonly labels = input<readonly string[] | null>(null);
  readonly format = input<(n: number) => string>(String);

  protected readonly at = signal<number | null>(null);
  protected readonly slot = computed(() => 100 / Math.max(1, this.values().length));

  /** What rises and what hangs, per bucket. */
  private readonly parts = computed(() => {
    const two = this.values2() ?? [];
    return this.values().map((v, i) => ({
      up: Math.max(0, v),
      down: this.kind() === 'signed' ? Math.max(0, -v) : this.kind() === 'mirror' ? Math.max(0, two[i] ?? 0) : 0,
    }));
  });

  /** Both directions share one scale; the baseline sits where they meet. */
  private readonly scale = computed(() => {
    const up = Math.max(0, ...this.parts().map((p) => p.up));
    const down = Math.max(0, ...this.parts().map((p) => p.down));
    const all = up + down || 1;
    const per = 30 / all;
    return { per, zero: up + down ? 1 + up * per : 31 };
  });
  protected readonly zero = computed(() => this.scale().zero);

  protected readonly bars = computed<Bar[]>(() => {
    const { per, zero } = this.scale();
    const w = Math.max(0.6, Math.min(9, this.slot() * 0.68));
    return this.parts().flatMap((p, i) => {
      const x = i * this.slot() + (this.slot() - w) / 2;
      const out: Bar[] = [];
      if (p.up) { const h = Math.max(1.2, p.up * per); out.push({ x, y: zero - h, w, h, down: false }); }
      if (p.down) { out.push({ x, y: zero, w, h: Math.max(1.2, p.down * per), down: true }); }
      return out;
    });
  });

  protected readonly read = computed(() => {
    const i = this.at();
    const labels = this.labels();
    if (i === null || !labels) return null;
    const x = (i + 0.5) * this.slot();
    const two = this.kind() === 'mirror' ? this.values2()?.[i] : undefined;
    return { x, left: x > 55, label: labels[i] ?? '', value: this.format()(this.values()[i] ?? 0), value2: two === undefined ? '' : this.format()(two) };
  });

  protected hover(ev: PointerEvent): void {
    if (!this.labels()) return;
    const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const n = this.values().length;
    if (!box.width || !n) return;
    this.at.set(Math.min(n - 1, Math.max(0, Math.floor(((ev.clientX - box.left) / box.width) * n))));
  }
}
