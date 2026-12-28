import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/** The real code's modules, row-major (`dark[r * size + c]`), without the quiet zone. */
export interface QrModules {
  readonly size: number;
  readonly dark: Uint8Array;
}

/** Anything that looks like a made `qrcode-generator` instance. */
export interface QrSource {
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}

/**
 * Side of the decorative "forge" grid. 31 is not a QR size (those are 17 + 4·v), and the data
 * cells are random noise, so the animation can never be read as a code — it only looks like one.
 */
export const FORGE_SIZE = 31;
/** Light modules around the real code (the QR spec's quiet zone). */
export const QR_QUIET = 4;
/** CSS side of the white field (and the canvas on it). */
export const QR_FIELD_PX = 192;
/** The forge plays at least this long, so a fast answer still gets its assembly. */
const MIN_FORGE_MS = 1700;
/** One "recompute" wave across the forge grid. */
const WAVE_MS = 1500;
/** The wave front travels one cell per this many ms. */
const WAVE_CELL_MS = 26;
/** The morph sweeps diagonally across the code in this time, each module flies MORPH_FLY_MS. */
const MORPH_SWEEP_MS = 420;
const MORPH_FLY_MS = 560;
/** A forge module covers this share of its cell (gaps read "digital"); the real code closes them. */
const FORGE_FILL = 0.84;
/* ds-ok: canvas colours. A QR needs a dark module on a white field whatever the theme, so these two
   are fixed literals (color-literal-ok); the glow takes the theme's --sc-accent at runtime. */
const INK = '#071019'; // color-literal-ok
const PAPER = '#ffffff'; // color-literal-ok
const GLOW_LEVELS = 4;

const enum Ease { Out, Back, InOut }
type Phase = 'forge' | 'morph' | 'ready';

/** The real code's matrix, copied out of the generator once. */
export function qrModules(q: QrSource): QrModules {
  const size = q.getModuleCount();
  const dark = new Uint8Array(size * size);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark[r * size + c] = q.isDark(r, c) ? 1 : 0;
  return { size, dark };
}

/**
 * A QR-like decoration: three finder squares, timing lines and an alignment square as `fixed`
 * structure, everything else random. `fixed` cells never flip during the waves.
 */
export function buildForgePattern(n: number, rand: () => number): { on: Uint8Array; fixed: Uint8Array } {
  const on = new Uint8Array(n * n);
  const fixed = new Uint8Array(n * n);
  const set = (r: number, c: number, v: number): void => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    on[r * n + c] = v;
    fixed[r * n + c] = 1;
  };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) on[r * n + c] = rand() < 0.5 ? 1 : 0;
  const finder = (r0: number, c0: number): void => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        set(r0 + r, c0 + c, ring === 4 || ring === 2 ? 0 : 1);
      }
    }
  };
  finder(0, 0);
  finder(0, n - 7);
  finder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0 ? 1 : 0);
    set(i, 6, i % 2 === 0 ? 1 : 0);
  }
  const a = n - 9;
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) set(a + r, a + c, Math.max(Math.abs(r), Math.abs(c)) === 1 ? 0 : 1);
  }
  return { on, fixed };
}

/** Integer device-pixel grid for the real code: module side `m`, top-left of module (0,0) at `off`. */
export function finalGrid(devPx: number, size: number): { m: number; off: number } {
  const cells = size + 2 * QR_QUIET;
  const m = Math.max(1, Math.floor(devPx / cells));
  const off = Math.floor((devPx - m * cells) / 2) + QR_QUIET * m;
  return { m, off };
}

function ease(kind: number, p: number): number {
  if (kind === Ease.Back) {
    const k = 1.55;
    const q = p - 1;
    return 1 + (k + 1) * q * q * q + k * q * q;
  }
  if (kind === Ease.InOut) return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const q = 1 - p;
  return 1 - q * q * q;
}

/**
 * The hand-off QR field (admin feedback #504). While the code is created, pixels fly in on a white
 * field and assemble into a QR-like pattern that keeps recomputing in waves, under a "Code wird
 * erzeugt …" tag. When `modules` arrives the same pixels morph into the real code, then a short
 * "Bereit" tag plays. The finished frame is drawn anew on whole device pixels from `modules` alone,
 * so nothing of the animation is left in the code that is scanned.
 *
 * One canvas, one rAF loop that stops once the code stands; all particle state lives in typed
 * arrays allocated up front, so a frame allocates nothing. Reduced motion: a faint still pattern,
 * then the code fades in.
 */
@Component({
  selector: 'sc-handoff-qr',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="field" [attr.data-phase]="phase()">
      <canvas #cv [attr.role]="phase() === 'ready' ? 'img' : null"
              [attr.aria-label]="phase() === 'ready' ? ('handoff.qrAlt' | translate) : null"
              [attr.aria-hidden]="phase() === 'ready' ? null : 'true'"></canvas>
      <span class="tag forge" [attr.aria-hidden]="phase() === 'ready' ? 'true' : null">
        <span class="dot" aria-hidden="true"></span>{{ 'handoff.loading' | translate }}
      </span>
      @if (phase() === 'ready') {
        <span class="tag done">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor"
               stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          {{ 'handoff.ready' | translate }}
        </span>
      }
    </div>
  `,
  styles: [`
    :host { display: block; inline-size: ${QR_FIELD_PX}px; block-size: ${QR_FIELD_PX}px; flex: none; }
    /* ds-ok: a QR needs a white field on every theme (quiet zone + contrast), so the paper is a literal. */
    .field { position: relative; inline-size: 100%; block-size: 100%; border-radius: 8px; overflow: hidden;
      background: #fff; /* color-literal-ok */
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--sc-accent) 30%, transparent),
                  0 8px 28px color-mix(in srgb, var(--sc-accent) 16%, transparent); }
    canvas { display: block; inline-size: 100%; block-size: 100%; }
    .tag { position: absolute; left: 50%; top: 50%; translate: -50% -50%; display: inline-flex; align-items: center;
      gap: var(--sc-space-2); padding: var(--sc-space-1) var(--sc-space-3); border-radius: 999px;
      inline-size: max-content; max-inline-size: calc(100% - 2 * var(--sc-space-2)); box-sizing: border-box;
      text-align: center; line-height: 1.3;
      font-size: max(13px, var(--sc-fs-floor)); font-weight: 600; letter-spacing: 0.02em; pointer-events: none;
      color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-bg-1) 84%, transparent);
      border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, transparent);
      backdrop-filter: blur(3px);
      box-shadow: 0 4px 18px color-mix(in srgb, var(--sc-depth, #000) 35%, transparent); }
    .forge { transition: opacity var(--sc-t-base, 280ms) var(--sc-e-io, ease), scale var(--sc-t-base, 280ms) var(--sc-e-io, ease); }
    .field:not([data-phase='forge']) .forge { opacity: 0; scale: 0.92; }
    .dot { flex: none; inline-size: 8px; block-size: 8px; border-radius: 50%; background: var(--sc-accent);
      box-shadow: 0 0 8px var(--sc-accent); animation: qr-pulse 1.1s var(--sc-e-io, ease) infinite; }
    @keyframes qr-pulse { 0%, 100% { opacity: 0.35; scale: 0.7; } 50% { opacity: 1; scale: 1; } }
    .done { color: var(--sc-accent); border-color: var(--sc-accent);
      animation: qr-done 1.9s var(--sc-e-out, ease-out) forwards; }
    @keyframes qr-done {
      0% { opacity: 0; scale: 0.8; }
      16% { opacity: 1; scale: 1.06; }
      26% { scale: 1; }
      72% { opacity: 1; scale: 1; }
      100% { opacity: 0; scale: 0.96; }
    }
    /* One light sweep across the finished code; it ends fully transparent, so the code scans clean. */
    .field::after { content: ''; position: absolute; inset: 0; pointer-events: none; opacity: 0;
      background: linear-gradient(115deg, transparent 30%, color-mix(in srgb, var(--sc-accent) 38%, transparent) 50%, transparent 70%);
      translate: -110% 0; }
    .field[data-phase='ready']::after { animation: qr-shine 0.9s var(--sc-e-io, ease) forwards; }
    @keyframes qr-shine { 0% { opacity: 1; translate: -110% 0; } 85% { opacity: 1; } 100% { opacity: 0; translate: 110% 0; } }
    @media (prefers-reduced-motion: reduce) {
      .dot { animation: none; opacity: 1; scale: 1; }
      .field[data-phase='ready']::after { animation: none; }
      .done { animation: qr-done-calm 1.9s ease forwards; }
      @keyframes qr-done-calm { 0% { opacity: 0; } 20%, 72% { opacity: 1; } 100% { opacity: 0; } }
      .field[data-phase='ready'] canvas { animation: qr-calm var(--sc-t-slow, 420ms) ease both; }
      @keyframes qr-calm { from { opacity: 0.3; } to { opacity: 1; } }
    }
  `],
})
export class HandoffQrComponent {
  /** null while the code is created; the real matrix once it exists. */
  readonly modules = input<QrModules | null>(null);

  protected readonly phase = signal<Phase>('forge');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly host = inject(ElementRef<HTMLElement>);

  private ctx: CanvasRenderingContext2D | null = null;
  private reduced = false;
  private W = 0;
  private dpr = 1;
  private raf = 0;
  private clock0 = 0;
  private lastT = 0;
  private forgeT0 = 0;
  private pending: QrModules | null = null;
  private shown: QrModules | null = null;
  private morphEnd = 0;
  private accent = '#4fd1ff'; // color-literal-ok: fallback only, replaced by --sc-accent
  private rgb = '79, 209, 255';
  private scan: CanvasGradient | null = null;

  /* Forge grid (device px). */
  private cell = 0;
  private gridOff = 0;
  private fixed: Uint8Array = new Uint8Array(0);
  private hx: Float32Array = new Float32Array(0);
  private hy: Float32Array = new Float32Array(0);
  private nextWave = 0;
  private waveT = -1e9;
  private waveX = 0;
  private waveY = 0;

  /* Particles: animation from (a) to (b), live draw values (d), all preallocated. */
  private cap = 0;
  private n = 0;
  private ax: Float32Array = new Float32Array(0);
  private ay: Float32Array = new Float32Array(0);
  private as: Float32Array = new Float32Array(0);
  private bx: Float32Array = new Float32Array(0);
  private by: Float32Array = new Float32Array(0);
  private bs: Float32Array = new Float32Array(0);
  private dx: Float32Array = new Float32Array(0);
  private dy: Float32Array = new Float32Array(0);
  private ds: Float32Array = new Float32Array(0);
  private glow: Float32Array = new Float32Array(0);
  private lvl: Uint8Array = new Uint8Array(0);
  private kind: Uint8Array = new Uint8Array(0);
  private t0: Float64Array = new Float64Array(0);
  private dur: Float32Array = new Float32Array(0);
  private flipAt: Float64Array = new Float64Array(0);
  private flipTo: Uint8Array = new Uint8Array(0);

  constructor() {
    effect(() => {
      const m = this.modules();
      untracked(() => this.onModules(m));
    });
    afterNextRender(() => this.init());
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.raf));
  }

  private init(): void {
    const cv = this.canvas().nativeElement;
    this.dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    this.W = Math.round(QR_FIELD_PX * this.dpr);
    cv.width = this.W;
    cv.height = this.W;
    this.ctx = cv.getContext('2d');
    if (!this.ctx) return;
    this.reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // The canvas normalises a colour it understands to #rrggbb: that is the theme accent, parsed once.
    const acc = getComputedStyle(this.host.nativeElement as HTMLElement).getPropertyValue('--sc-accent').trim();
    this.ctx.fillStyle = this.accent;
    if (acc) this.ctx.fillStyle = acc;
    const hex = String(this.ctx.fillStyle);
    if (/^#[0-9a-f]{6}$/i.test(hex)) {
      this.accent = hex;
      this.rgb = `${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}`;
    }

    const cells = FORGE_SIZE + 2 * QR_QUIET;
    this.cell = this.W / cells;
    this.gridOff = QR_QUIET * this.cell;
    const nn = FORGE_SIZE * FORGE_SIZE;
    this.hx = new Float32Array(nn);
    this.hy = new Float32Array(nn);
    for (let r = 0; r < FORGE_SIZE; r++) {
      for (let c = 0; c < FORGE_SIZE; c++) {
        this.hx[r * FORGE_SIZE + c] = this.gridOff + (c + 0.5) * this.cell;
        this.hy[r * FORGE_SIZE + c] = this.gridOff + (r + 0.5) * this.cell;
      }
    }
    this.ensureCapacity(nn);
    this.n = nn;
    const band = this.cell * 5;
    this.scan = this.ctx.createLinearGradient(0, 0, 0, band);
    this.scan.addColorStop(0, `rgba(${this.rgb}, 0)`);
    this.scan.addColorStop(0.75, `rgba(${this.rgb}, 0.2)`);
    this.scan.addColorStop(1, `rgba(${this.rgb}, 0.5)`);

    this.clock0 = performance.now();
    this.forgeT0 = 0;
    this.lastT = 0;
    this.startForge(0, true);
    if (this.pending) this.onModules(this.pending);
    else if (this.reduced) this.drawStill();
    else this.loop();
  }

  private onModules(m: QrModules | null): void {
    this.pending = m;
    if (!this.ctx) return;
    const t = performance.now() - this.clock0;
    if (!m) {
      if (this.phase() === 'forge') return;
      this.shown = null;
      this.forgeT0 = t;
      this.startForge(t, false);
      this.phase.set('forge');
      if (this.reduced) this.drawStill();
      else this.loop();
      return;
    }
    if (this.shown === m) return;
    if (this.reduced) {
      this.shown = m;
      this.drawFinal(m);
      this.phase.set('ready');
      return;
    }
    if (this.phase() !== 'forge') {
      this.startMorph(t, m);
      this.loop();
    }
    // In the forge the loop picks it up once MIN_FORGE_MS have passed.
  }

  private loop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    const t = now - this.clock0;
    const dt = Math.min(64, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (this.phase() === 'forge') {
      if (this.pending && t - this.forgeT0 >= MIN_FORGE_MS) {
        this.startMorph(t, this.pending);
      } else {
        if (t >= this.nextWave) this.startWave(t);
        this.runFlips(t);
      }
    }
    if (this.phase() === 'morph' && t >= this.morphEnd && this.shown) {
      this.drawFinal(this.shown);
      this.phase.set('ready');
      return;
    }
    this.draw(t, dt);
    this.raf = requestAnimationFrame(this.frame);
  };

  private ensureCapacity(n: number): void {
    if (n <= this.cap) return;
    const grow32 = (a: Float32Array): Float32Array => { const b = new Float32Array(n); b.set(a); return b; };
    const grow64 = (a: Float64Array): Float64Array => { const b = new Float64Array(n); b.set(a); return b; };
    const grow8 = (a: Uint8Array): Uint8Array => { const b = new Uint8Array(n); b.set(a); return b; };
    this.ax = grow32(this.ax); this.ay = grow32(this.ay); this.as = grow32(this.as);
    this.bx = grow32(this.bx); this.by = grow32(this.by); this.bs = grow32(this.bs);
    this.dx = grow32(this.dx); this.dy = grow32(this.dy); this.ds = grow32(this.ds);
    this.glow = grow32(this.glow); this.dur = grow32(this.dur);
    this.lvl = grow8(this.lvl); this.kind = grow8(this.kind); this.flipTo = grow8(this.flipTo);
    this.t0 = grow64(this.t0); this.flipAt = grow64(this.flipAt);
    for (let i = this.cap; i < n; i++) this.flipAt[i] = -1;
    this.cap = n;
  }

  /** A fresh pattern; pixels fly in from outside (first time) or from where they stand. */
  private startForge(t: number, scatter: boolean): void {
    const nn = FORGE_SIZE * FORGE_SIZE;
    const pat = buildForgePattern(FORGE_SIZE, Math.random);
    this.fixed = pat.fixed;
    const W = this.W;
    const on = this.cell * FORGE_FILL;
    for (let i = 0; i < this.n; i++) {
      if (i >= nn) {
        // Extra pixels from a bigger real code fade out where they are.
        this.anim(i, this.dx[i], this.dy[i], this.ds[i], this.dx[i], this.dy[i], 0, t, 300, Ease.Out);
        continue;
      }
      const target = pat.on[i] ? on : 0;
      if (scatter) {
        const ang = Math.random() * Math.PI * 2;
        const rad = W * (0.55 + Math.random() * 0.6);
        const sx = W / 2 + Math.cos(ang) * rad;
        const sy = W / 2 + Math.sin(ang) * rad;
        // The structure lands first, the data pixels swarm in after it; all are home by ~1.6 s.
        const first = pat.fixed[i] ? 0 : 160;
        const delay = first + Math.random() * 520;
        this.anim(i, sx, sy, this.cell * 0.5, this.hx[i], this.hy[i], target, t + delay, 560 + Math.random() * 360, Ease.Back);
        this.dx[i] = sx; this.dy[i] = sy; this.ds[i] = this.cell * 0.5;
      } else {
        this.anim(i, this.dx[i], this.dy[i], this.ds[i], this.hx[i], this.hy[i], target, t + Math.random() * 380, 640, Ease.Back);
      }
      this.flipAt[i] = -1;
      this.glow[i] = pat.fixed[i] ? 1 : 0.5;
    }
    this.nextWave = t + 1100;
  }

  private anim(i: number, ax: number, ay: number, as: number, bx: number, by: number, bs: number,
               t0: number, dur: number, kind: Ease): void {
    this.ax[i] = ax; this.ay[i] = ay; this.as[i] = as;
    this.bx[i] = bx; this.by[i] = by; this.bs[i] = bs;
    this.t0[i] = t0; this.dur[i] = dur; this.kind[i] = kind;
  }

  /** A recompute wave: a ring runs out from a random point, a third of the data cells flip as it passes. */
  private startWave(t: number): void {
    const N = FORGE_SIZE;
    const oc = Math.random() * N;
    const or = Math.random() * N;
    this.waveT = t;
    this.waveX = this.gridOff + oc * this.cell;
    this.waveY = this.gridOff + or * this.cell;
    for (let i = 0; i < N * N; i++) {
      if (this.fixed[i]) {
        this.glow[i] = Math.max(this.glow[i], 0.35);
        continue;
      }
      if (Math.random() > 0.32) continue;
      const c = i % N;
      const r = (i - c) / N;
      const d = Math.hypot(c + 0.5 - oc, r + 0.5 - or);
      this.flipAt[i] = t + d * WAVE_CELL_MS;
      this.flipTo[i] = this.bs[i] > 0 ? 0 : 1;
    }
    this.nextWave = t + WAVE_MS;
  }

  private runFlips(t: number): void {
    const on = this.cell * FORGE_FILL;
    const nn = FORGE_SIZE * FORGE_SIZE;
    for (let i = 0; i < nn; i++) {
      const at = this.flipAt[i];
      if (at < 0 || t < at) continue;
      this.flipAt[i] = -1;
      if (this.flipTo[i]) {
        // Pops up beside its cell and snaps in.
        const k = this.cell * 1.6;
        this.anim(i, this.hx[i] + (Math.random() - 0.5) * k, this.hy[i] + (Math.random() - 0.5) * k, this.cell * 0.3,
                  this.hx[i], this.hy[i], on, t, 420, Ease.Back);
      } else {
        this.anim(i, this.dx[i], this.dy[i], this.ds[i],
                  this.hx[i] + (Math.random() - 0.5) * this.cell, this.hy[i] - this.cell * 0.8, 0, t, 300, Ease.Out);
      }
      this.glow[i] = 1;
    }
  }

  /**
   * Pair the forge's lit pixels with the real dark modules in reading order, so the pattern flows into
   * the code instead of exploding; spare pixels fade, missing ones grow out of unlit cells.
   */
  private startMorph(t: number, m: QrModules): void {
    this.shown = m;
    this.phase.set('morph');
    const nn = FORGE_SIZE * FORGE_SIZE;
    let dark = 0;
    for (const v of m.dark) dark += v;
    // Lit + unlit forge pixels are FORGE_SIZE²; only a code with more dark modules needs extra ones.
    const need = Math.max(this.n, dark);
    this.ensureCapacity(need);
    for (let i = this.n; i < need; i++) {
      this.dx[i] = this.W / 2; this.dy[i] = this.W / 2; this.ds[i] = 0;
    }
    this.n = need;
    const { m: mod, off } = finalGrid(this.W, m.size);
    const used = this.lvl; // reuse as a scratch "assigned" mark
    used.fill(0);
    let lit = 0;
    let unlit = 0;
    let extra = nn;
    const S = m.size;
    for (let r = 0; r < S; r++) {
      for (let c = 0; c < S; c++) {
        if (!m.dark[r * S + c]) continue;
        while (lit < nn && (this.bs[lit] <= 0 || used[lit])) lit++;
        let p: number;
        if (lit < nn) p = lit++;
        else {
          while (unlit < nn && used[unlit]) unlit++;
          p = unlit < nn ? unlit++ : extra++;
        }
        used[p] = 1;
        const delay = ((r + c) / (2 * S)) * MORPH_SWEEP_MS + Math.random() * 50;
        this.anim(p, this.dx[p], this.dy[p], this.ds[p], off + (c + 0.5) * mod, off + (r + 0.5) * mod, mod,
                  t + delay, MORPH_FLY_MS, Ease.InOut);
        this.flipAt[p] = -1;
      }
    }
    for (let i = 0; i < this.n; i++) {
      this.flipAt[i] = -1;
      if (used[i]) continue;
      this.anim(i, this.dx[i], this.dy[i], this.ds[i], this.dx[i], this.dy[i] - this.cell * 0.6, 0,
                t + Math.random() * 220, 360, Ease.Out);
    }
    this.waveT = t;
    this.waveX = 0;
    this.waveY = 0;
    this.morphEnd = t + MORPH_SWEEP_MS + 50 + MORPH_FLY_MS + 40;
  }

  private draw(t: number, dt: number): void {
    const ctx = this.ctx!;
    const W = this.W;
    const forge = this.phase() === 'forge';
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, W);

    // Blueprint: a faint dot on every cell of the forge grid.
    const nn = FORGE_SIZE * FORGE_SIZE;
    const dot = Math.max(1, this.dpr * 1.2);
    ctx.globalAlpha = forge ? 0.09 : Math.max(0, 0.09 * (1 - (t - this.waveT) / 400));
    if (ctx.globalAlpha > 0) {
      ctx.fillStyle = INK;
      ctx.beginPath();
      for (let i = 0; i < nn; i++) ctx.rect(this.hx[i] - dot / 2, this.hy[i] - dot / 2, dot, dot);
      ctx.fill();
    }

    // Scan beam, top to bottom (the gradient is made once and moved).
    if (forge && this.scan) {
      const band = this.cell * 5;
      const y = ((t % 1800) / 1800) * (W + band) - band;
      ctx.globalAlpha = 1;
      ctx.translate(0, y);
      ctx.fillStyle = this.scan;
      ctx.fillRect(0, 0, W, band);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    // Particles: positions, then one ink pass and one pass per glow level.
    const decay = Math.exp(-dt / 260);
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const d = this.dur[i];
      let p = d > 0 ? (t - this.t0[i]) / d : 1;
      p = p < 0 ? 0 : p > 1 ? 1 : p;
      const e = ease(this.kind[i], p);
      this.dx[i] = this.ax[i] + (this.bx[i] - this.ax[i]) * e;
      this.dy[i] = this.ay[i] + (this.by[i] - this.ay[i]) * e;
      const s = this.as[i] + (this.bs[i] - this.as[i]) * e;
      this.ds[i] = s > 0 ? s : 0;
      const g = this.glow[i] * decay;
      this.glow[i] = g;
      const fly = p < 1 ? 1 - p : 0;
      const gg = g > fly ? g : fly;
      this.lvl[i] = gg < 0.12 ? 0 : Math.min(GLOW_LEVELS, Math.ceil(gg * GLOW_LEVELS));
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = INK;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const s = this.ds[i];
      if (s < 0.4) continue;
      ctx.rect(this.dx[i] - s / 2, this.dy[i] - s / 2, s, s);
    }
    ctx.fill();
    ctx.fillStyle = this.accent;
    for (let k = 1; k <= GLOW_LEVELS; k++) {
      ctx.globalAlpha = (k / GLOW_LEVELS) * 0.92;
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < n; i++) {
        if (this.lvl[i] !== k) continue;
        const s = this.ds[i];
        if (s < 0.4) continue;
        ctx.rect(this.dx[i] - s / 2, this.dy[i] - s / 2, s, s);
        any = true;
      }
      if (any) ctx.fill();
    }

    // The wave ring.
    const age = t - this.waveT;
    const maxR = W * 1.5;
    const rad = (age / WAVE_CELL_MS) * this.cell * (forge ? 1 : 2.2);
    if (rad > 0 && rad < maxR) {
      ctx.globalAlpha = 0.55 * (1 - rad / maxR);
      ctx.strokeStyle = this.accent;
      ctx.lineWidth = this.dpr * 1.5;
      ctx.beginPath();
      ctx.arc(this.waveX, this.waveY, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Reduced motion: the forge pattern stands still and faint. */
  private drawStill(): void {
    const ctx = this.ctx!;
    const nn = FORGE_SIZE * FORGE_SIZE;
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, this.W, this.W);
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = INK;
    ctx.beginPath();
    for (let i = 0; i < nn; i++) {
      const s = this.bs[i];
      if (s <= 0) continue;
      ctx.rect(this.hx[i] - s / 2, this.hy[i] - s / 2, s, s);
      this.dx[i] = this.hx[i]; this.dy[i] = this.hy[i]; this.ds[i] = s;
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  /** The scanned frame: drawn from `m` alone on whole device pixels, row runs merged. */
  private drawFinal(m: QrModules): void {
    cancelAnimationFrame(this.raf);
    const ctx = this.ctx!;
    const { m: mod, off } = finalGrid(this.W, m.size);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, this.W, this.W);
    ctx.fillStyle = INK;
    const S = m.size;
    for (let r = 0; r < S; r++) {
      let c = 0;
      while (c < S) {
        if (!m.dark[r * S + c]) { c++; continue; }
        const start = c;
        while (c < S && m.dark[r * S + c]) c++;
        ctx.fillRect(off + start * mod, off + r * mod, (c - start) * mod, mod);
      }
    }
  }
}
