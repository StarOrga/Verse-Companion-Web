import { Injectable, computed, signal } from '@angular/core';
import { ACTS, Act } from './firework-acts';
import { HolidayId, seasonOf } from './holidays';

export const FIREWORK_STORAGE_KEY = 'sc.fireworks';
export const TEMPO_MIN = 0.1;
export const TEMPO_MAX = 2;
/** Times the day's own number: nothing by itself .. five times as many. */
export const AMOUNT_MIN = 0;
export const AMOUNT_MAX = 5;

const ALL_ON: Readonly<Record<Act, boolean>> = { twinkle: true, rocket: true, hq: true, giant: true };

/**
 * The reader's hand on a holiday's show: what goes up by itself and how much of it, how fast time
 * runs, and their own launches. The scene plays it (scene-fireworks.component), the desk sets it
 * (firework-desk.component). The settings last for one holiday; the next one starts in full.
 */
@Injectable({ providedIn: 'root' })
export class FireworkDeskService {
  private readonly stage = signal<((act: Act) => void) | null>(null);
  /** The show is on stage and in view: only then is there anything to control. */
  readonly live = computed(() => this.stage() !== null && this.inView());
  readonly inView = signal(false);
  readonly tempo = signal(1);
  /** How much goes up by itself, as a multiple of the day's own number. */
  readonly amount = signal(1);
  readonly on = signal<Readonly<Record<Act, boolean>>>(ALL_ON);

  /** Whose show is on stage. */
  readonly holiday = signal<HolidayId>('newYear');
  /** A preview (holiday-preview.service) starts in full and leaves no trace. */
  private keep = false;

  /** A holiday's show takes the stage, with the settings the reader left it with this season. */
  begin(holiday: HolidayId, keep: boolean): void {
    this.holiday.set(holiday);
    this.keep = keep;
    this.tempo.set(1);
    this.amount.set(1);
    this.on.set(ALL_ON);
    if (keep) this.restore();
  }

  /** The scene takes the launches from here on; the returned function hands them back. */
  attach(launch: (act: Act) => void): () => void {
    this.stage.set(launch);
    return () => {
      if (this.stage() === launch) this.stage.set(null);
    };
  }

  launch(act: Act): void {
    this.stage()?.(act);
  }

  toggle(act: Act): void {
    this.on.update((on) => ({ ...on, [act]: !on[act] }));
    this.store();
  }

  setTempo(value: number): void {
    if (!Number.isFinite(value)) return;
    this.tempo.set(Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, value)));
    this.store();
  }

  setAmount(value: number): void {
    if (!Number.isFinite(value)) return;
    this.amount.set(Math.min(AMOUNT_MAX, Math.max(AMOUNT_MIN, value)));
    this.store();
  }

  private store(): void {
    if (!this.keep) return;
    try {
      localStorage.setItem(FIREWORK_STORAGE_KEY, JSON.stringify({ season: seasonOf(this.holiday(), new Date()), tempo: this.tempo(), amount: this.amount(), on: this.on() }));
    } catch {
      // Storage blocked: the settings hold until the page is left.
    }
  }

  private restore(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(FIREWORK_STORAGE_KEY) ?? 'null') as { season?: unknown; tempo?: unknown; amount?: unknown; on?: Partial<Record<Act, unknown>> } | null;
      if (!saved || saved.season !== seasonOf(this.holiday(), new Date())) return;
      if (typeof saved.tempo === 'number' && saved.tempo >= TEMPO_MIN && saved.tempo <= TEMPO_MAX) this.tempo.set(saved.tempo);
      // Missing in what was stored before the slider existed: the day's own number.
      if (typeof saved.amount === 'number' && saved.amount >= AMOUNT_MIN && saved.amount <= AMOUNT_MAX) this.amount.set(saved.amount);
      const on = { ...ALL_ON };
      for (const act of ACTS) on[act] = saved.on?.[act] !== false;
      this.on.set(on);
    } catch {
      // Nothing usable stored: the full show.
    }
  }
}
