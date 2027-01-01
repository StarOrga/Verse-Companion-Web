import { TestBed } from '@angular/core/testing';
import { seeded } from '../../../verse/pages/briefing/planet/planet-world';
import { ascent, glide, positionAt, rotation, turn, velocityAt } from './firework-physics';
import { KIND, Particle, ShellPlan, ShellType, writeShell, writeTwinkle } from './firework-shells';
import { ACTS, Act } from './firework-acts';
import { FIREWORK_STORAGE_KEY, FireworkDeskService } from './firework-desk.service';
import { COST, FireworkShow, ShowView } from './firework-show';
import { isNewYearsDay } from './holidays';
import { FLOATS, ParticleRing } from './particle-ring';

const TYPES: readonly ShellType[] = ['peony', 'chrysanthemum', 'willow', 'palm', 'ring', 'crossette', 'crackle'];
const plan = (type: ShellType, over: Partial<ShellPlan> = {}): ShellPlan => ({
  from: [0, 1, 0], up: [0, 1, 0], lean: [0.02, 0, 0], height: 0.3, radius: 0.1, climb: 2, type,
  c1: [1, 0, 0], c2: [0, 0, 1], stars: 80, sparks: 10, exhaust: 500, size: 2, burn: 2, glare: 1, ...over,
});
const write = (p: ShellPlan): { parts: Particle[]; fuse: number } => {
  const parts: Particle[] = [];
  const fuse = writeShell(p, seeded(7), (q) => parts.push(q));
  return { parts, fuse };
};
/** The hub at 1920 x 1080 as measured: rim at 684 px, radius 80 % of the width. */
const DESKTOP: ShowView = { cx: 955, cy: 684 + 1528, r: 1528, w: 1910, h: 1080 };

describe('New Year\'s fireworks', () => {
  it('knows 1 January from its first to its last minute', () => {
    expect(isNewYearsDay(new Date(2026, 11, 31, 23, 59, 59))).toBe(false);
    expect(isNewYearsDay(new Date(2027, 0, 1, 0, 0, 0))).toBe(true);
    expect(isNewYearsDay(new Date(2027, 0, 1, 23, 59, 59))).toBe(true);
    expect(isNewYearsDay(new Date(2027, 0, 2, 0, 0, 0))).toBe(false);
  });

  it('brings a rocket to rest exactly at its height', () => {
    const { v0, vt } = ascent(0.4, 2.5, 0.3);
    const body = { p: [0, 1, 0] as const, v: [0, v0, 0] as const, up: [0, 1, 0] as const, k: 0.3, vt };
    expect(positionAt(body, 2.5)[1]).toBeCloseTo(1.4, 6);
    expect(velocityAt(body, 2.5)[1]).toBeCloseTo(0, 6);
    // Slowing down all the way: the first half of the time covers most of the height.
    expect(positionAt(body, 1.25)[1] - 1).toBeGreaterThan(0.28);
  });

  it('matches its closed form with a stepped simulation of drag and gravity', () => {
    const body = { p: [0, 0, 0] as const, v: [0.3, 0.5, 0] as const, up: [0, 1, 0] as const, k: 1.7, vt: 0.1 };
    let x = 0, y = 0, vx = 0.3, vy = 0.5;
    const dt = 1e-4;
    for (let i = 0; i < 15_000; i++) {
      vx -= body.k * vx * dt;
      vy -= (body.k * vy + body.k * body.vt) * dt;
      x += vx * dt;
      y += vy * dt;
    }
    expect(positionAt(body, 1.5)[0]).toBeCloseTo(x, 3);
    expect(positionAt(body, 1.5)[1]).toBeCloseTo(y, 3);
  });

  it('gives every shell a climb with a tail of embers, then a burst', () => {
    for (const type of TYPES) {
      const { parts, fuse } = write(plan(type));
      const climbing = parts.filter((p) => p.at < fuse && p.kind === KIND.ember);
      expect(climbing.length, type).toBe(500);
      expect(parts.filter((p) => p.kind === KIND.flash).length, type).toBe(1);
      expect(parts.filter((p) => p.at >= fuse && p.kind === KIND.star).length, type).toBeGreaterThan(8);
      for (const p of parts) {
        expect(p.life).toBeGreaterThan(0);
        expect(p.k).toBeGreaterThan(0);
        expect([...p.p, ...p.v, p.at, p.life, p.size].every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('sheds the tail along the flight, slower than the rocket and braked sooner', () => {
    const p = plan('peony');
    const { parts, fuse } = write(p);
    const rocket = parts[0];
    for (const e of parts.filter((q) => q.at < fuse && q.kind === KIND.ember)) {
      const here = positionAt(rocket, e.at), speed = Math.hypot(...velocityAt(rocket, e.at));
      expect(Math.hypot(e.p[0] - here[0], e.p[1] - here[1], e.p[2] - here[2])).toBeLessThan(1e-9);
      expect(e.v[1]).toBeLessThan(Math.max(speed, p.radius));
      expect(e.k).toBeGreaterThan(rocket.k * 5);
    }
  });

  it('opens a burst about as wide as planned', () => {
    const { parts, fuse } = write(plan('peony'));
    const stars = parts.filter((p) => p.at === fuse && p.kind === KIND.star);
    const x = stars.map((s) => positionAt(s, s.life)[0]);
    const half = (Math.max(...x) - Math.min(...x)) / 2;
    expect(half).toBeGreaterThan(0.075);
    expect(half).toBeLessThan(0.115);
  });

  it('pops small over a town without a visible climb', () => {
    const parts: Particle[] = [];
    writeTwinkle([0, 0, 1], [0, 0, 1], 0.003, [1, 0, 0], seeded(3), (p) => parts.push(p));
    expect(parts.length).toBeLessThan(24);
    expect(Math.max(...parts.map((p) => p.at + p.life))).toBeLessThan(2);
  });

  it('turns a direction there and back', () => {
    const axis = [0, 0.6, 0.8] as const, v = [0.2, -0.4, 0.9] as const;
    const back = turn(rotation(axis, -1.1), turn(rotation(axis, 1.1), v));
    back.forEach((c, i) => expect(c).toBeCloseTo(v[i], 9));
    expect(glide(2, 1e6)).toBeCloseTo(0.5, 6);
  });

  describe('the show', () => {
    interface Shot { at: number; pinned: boolean; parts: Particle[] }
    const run = (seconds: number, view: ShowView, setup?: (s: FireworkShow) => void): Shot[] => {
      const shots: Shot[] = [];
      let now = 0;
      const show = new FireworkShow((pinned, w) => {
        const parts: Particle[] = [];
        w((p) => parts.push(p));
        shots.push({ at: now, pinned, parts });
      }, seeded(11));
      setup?.(show);
      for (; now < seconds; now += 1 / 60) show.step(1 / 60, view);
      return shots;
    };
    const only = (act: 'twinkle' | 'rocket' | 'hq' | 'giant') => (s: FireworkShow): void => {
      for (const a of ['twinkle', 'rocket', 'hq', 'giant'] as const) s.on[a] = a === act;
    };
    const flash = (s: Shot): Particle => s.parts.find((p) => p.kind === KIND.flash)!;
    const px = (p: Particle, v: ShowView): [number, number] => [v.cx + p.p[0] * v.r, v.cy - p.p[1] * v.r];

    it('pops all over the visible world', () => {
      const shots = run(10, DESKTOP, only('twinkle'));
      expect(shots.length).toBeGreaterThan(200);
      const x = shots.map((s) => px(flash(s), DESKTOP)[0]);
      for (let third = 0; third < 3; third++) {
        const n = x.filter((v) => v >= (third * 1910) / 3 && v < ((third + 1) * 1910) / 3).length;
        expect(n).toBeGreaterThan(shots.length * 0.1);
      }
    });

    it('sends the giants to the sun\'s height, inside the stage, never twice from the same side', () => {
      const shots = run(150, DESKTOP, only('giant'));
      expect(shots.length).toBeGreaterThan(9);
      let last = '';
      for (const s of shots) {
        const [x, y] = px(flash(s), DESKTOP);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(1910);
        expect(y).toBeGreaterThan(60);
        expect(y).toBeLessThan(320);
        const lane = x < 650 ? 'left' : x > 1280 ? 'right' : 'middle';
        expect(lane).not.toBe(last);
        last = lane;
      }
      // Large, bright bursts stay far apart: nothing here may strobe the whole screen.
      for (let i = 1; i < shots.length; i++) expect(shots[i].at - shots[i - 1].at).toBeGreaterThan(6);
    });

    it('sends no giant up once the sky is scrolled away', () => {
      expect(run(60, { ...DESKTOP, cy: DESKTOP.r + 80 }, only('giant'))).toEqual([]);
    });

    it('launches the salute from the outpost, which does not turn with the planet', () => {
      const shots = run(40, DESKTOP, only('hq'));
      expect(shots.length).toBeGreaterThan(12);
      for (const s of shots) {
        expect(s.pinned).toBe(true);
        expect(Math.abs(s.parts[0].p[0])).toBeLessThan(0.045);
        expect(s.parts[0].p[1]).toBeCloseTo(1, 1);
      }
    });

    it('stays within the ring buffer: no spark is overwritten before it has gone out', () => {
      const shots = run(90, DESKTOP);
      const all = shots.map((s) => ({ n: s.parts.length, at: s.at, end: s.at + s.parts.reduce((m, p) => Math.max(m, p.at + p.life), 0) }));
      let worst = 0;
      all.forEach((s, i) => {
        let n = 0;
        for (let j = i; j < all.length && all[j].at < s.end; j++) n += all[j].n;
        worst = Math.max(worst, n);
      });
      expect(worst).toBeLessThan(90_000);
    });
  });

  describe('how much goes up by itself', () => {
    /** The show over a real ring of a desktop's size; counts what each act bursts, second by second. */
    const watch = (setup: (s: FireworkShow) => void, seconds: number, during?: (s: FireworkShow, t: number) => void) => {
      const ring = new ParticleRing(2_000, 900_000);
      let clock = 0, flashes = 0, peak = 0;
      const perSecond: number[] = [];
      const show = new FireworkShow((pinned, w) => ring.write(clock, pinned, (v) => v, (emit) => w((p) => {
        if (p.kind === KIND.flash) flashes++;
        emit(p);
      })), seeded(9), ring);
      setup(show);
      for (let i = 0; i < seconds * 30; i++) {
        during?.(show, clock);
        show.step(1 / 30, DESKTOP);
        clock += 1 / 30;
        ring.settle(clock);
        peak = Math.max(peak, ring.used);
        if (i % 30 === 29) perSecond.push(flashes), (flashes = 0);
      }
      return { perSecond, total: perSecond.reduce((a, b) => a + b, 0), peak };
    };
    const act = (one: Act, over: Partial<Pick<FireworkShow, 'amount' | 'newDay'>> = {}) => (s: FireworkShow): void => {
      for (const a of ACTS) s.on[a] = a === one;
      Object.assign(s, over);
    };

    it('sends up far more on 1 January, above all on the planet, without a gap', () => {
      const day = watch(act('twinkle'), 20), fire = watch(act('twinkle', { newDay: true }), 20);
      expect(fire.total).toBeGreaterThan(day.total * 6);
      expect(Math.min(...fire.perSecond)).toBeGreaterThan(150);
      for (const [one, times] of [['rocket', 3.5], ['hq', 2.5], ['giant', 6]] as const) {
        expect(watch(act(one, { newDay: true }), 60).total, one).toBeGreaterThan(watch(act(one), 60).total * times);
      }
    });

    it('turns to continuous fire at midnight while it runs', () => {
      const { perSecond } = watch(act('twinkle'), 20, (s, t) => (s.newDay = t >= 10));
      const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
      expect(mean(perSecond.slice(0, 10))).toBeLessThan(50);
      expect(mean(perSecond.slice(11))).toBeGreaterThan(200);
    });

    it('launches nothing by itself at 0 %, but still what is pressed', () => {
      for (const newDay of [false, true]) {
        expect(watch((s) => Object.assign(s, { amount: 0, newDay }), 30).total).toBe(0);
        const byHand = watch((s) => {
          Object.assign(s, { amount: 0, newDay });
          for (let i = 0; i < 3; i++) s.press('giant');
        }, 10);
        expect(byHand.total).toBe(3);
      }
    });

    it('launches five times as many at 500 %', () => {
      for (const one of ACTS) {
        const ratio = watch(act(one, { amount: 5 }), 120).total / watch(act(one), 120).total;
        expect(ratio, one).toBeGreaterThan(4);
        expect(ratio, one).toBeLessThan(6);
      }
    });

    it('stays bounded at 500 % on 1 January and leaves room for the reader', () => {
      const { peak, perSecond } = watch((s) => Object.assign(s, { amount: 5, newDay: true }), 40);
      expect(peak).toBeLessThan(600_000);
      expect(Math.min(...perSecond.slice(2))).toBeGreaterThan(500);
    });

    it('knows when the reader fills the sky', () => {
      const show = new FireworkShow(() => undefined, seeded(1));
      show.step(1 / 30, DESKTOP);
      expect(show.joined).toBe(false);
      show.press('rocket');
      show.step(1 / 30, DESKTOP);
      expect(show.joined).toBe(true);
      for (let i = 0; i < 400; i++) show.step(1 / 30, DESKTOP);
      expect(show.joined).toBe(false);
    });
  });

  describe('launched by hand', () => {
    /** The real show over the real ring, without a screen: every particle still burning is checked for its place. */
    const sky = (base: number, max: number) => {
      const ring = new ParticleRing(base, max);
      let clock = 0, launched = 0;
      const show = new FireworkShow((pinned, w) => {
        launched++;
        ring.write(clock, pinned, (v) => v, w);
      }, seeded(5), ring);
      for (const a of ACTS) show.on[a] = false;
      const step = (seconds: number): void => {
        for (let t = 0; t < seconds; t += 1 / 30) {
          show.step(1 / 30, DESKTOP);
          clock += 1 / 30;
          ring.settle(clock);
        }
      };
      return { ring, show, step, launches: () => launched };
    };

    it('never puts more into the air per launch than it asked room for', () => {
      for (const act of ['rocket', 'hq', 'giant'] as Act[]) {
        for (let i = 0; i < 40; i++) {
          let n = 0;
          const show = new FireworkShow((_, w) => w(() => n++), seeded(i + 1));
          show.fire(act, DESKTOP, true);
          expect(n, act).toBeLessThan(COST[act]);
        }
      }
    });

    it('sends up exactly as many giants as were pressed, also when the sky is full', () => {
      const { show, step, ring, launches } = sky(2_000, 120_000);
      for (let i = 0; i < 100; i++) show.press('giant');
      step(2);
      expect(show.waiting).toBeGreaterThan(0);
      expect(ring.used).toBeLessThanOrEqual(120_000);
      step(240);
      expect(show.waiting).toBe(0);
      expect(launches()).toBe(100);
    });

    it('drops the waiting presses of an act that is switched off', () => {
      const { show, step } = sky(2_000, 40_000);
      for (let i = 0; i < 50; i++) show.press('giant');
      step(0.5);
      show.hush('giant');
      expect(show.waiting).toBe(0);
    });

    it('lights the whole visible planet after 500 presses on the towns', () => {
      const glows: Particle[] = [];
      const show = new FireworkShow((_, w) => w((p) => p.kind === KIND.ground && p.life === 3 && glows.push(p)), seeded(5));
      for (const a of ACTS) show.on[a] = false;
      for (let i = 0; i < 500; i++) show.press('twinkle');
      for (let t = 0; t < 2; t += 1 / 30) show.step(1 / 30, DESKTOP);
      const hit = new Set(glows.map((p) => {
        const x = DESKTOP.cx + p.p[0] * DESKTOP.r, rim = Math.sqrt(1 - p.p[0] ** 2), y = (rim - p.p[1]) / Math.max(0.02, rim - (DESKTOP.cy - DESKTOP.h) / DESKTOP.r);
        return `${Math.floor((x / DESKTOP.w) * 8)}:${Math.min(2, Math.floor(y * 3))}`;
      }));
      expect(hit.size).toBeGreaterThanOrEqual(22);
    });

    it('grows instead of writing over what still burns, and gives the memory back', () => {
      const ring = new ParticleRing(100, 1_000);
      const born = (i: number): Particle => ({ p: [i, 0, 0], v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: 0, life: 1 + Math.floor(i / 30), size: i, c1: [1, 1, 1], c2: [1, 1, 1], kind: KIND.star });
      let next = 0, clock = 0;
      const launch = (n: number): void => ring.write(clock, false, (v) => v, (emit) => {
        for (let i = 0; i < n; i++) emit(born(next++));
      });
      const ids = (): number[] => ring.living().flatMap(([a, b]) => Array.from({ length: b - a }, (_, i) => ring.data[(a + i) * FLOATS]));
      launch(30);
      launch(30);
      clock = 1.5; // the first launch is out, the ring's start moves on
      ring.settle(clock);
      for (let i = 0; i < 10; i++) launch(30);
      expect(ids()).toEqual(Array.from({ length: 330 }, (_, i) => 30 + i));
      expect(ring.capacity).toBeGreaterThanOrEqual(330);
      ring.settle(1e6);
      expect(ring.used).toBe(0);
      expect(ring.capacity).toBe(100);
    });

    it('stops at its limit and keeps the oldest', () => {
      const ring = new ParticleRing(10, 50);
      ring.write(0, false, (v) => v, (emit) => {
        for (let i = 0; i < 80; i++) emit({ p: [i, 0, 0], v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: 0, life: 1, size: 1, c1: [1, 1, 1], c2: [1, 1, 1], kind: KIND.star });
      });
      expect(ring.used).toBe(50);
      expect(ring.room).toBe(0);
      expect(ring.data[49 * FLOATS]).toBe(49);
    });
  });

  describe('the desk', () => {
    beforeEach(() => localStorage.removeItem(FIREWORK_STORAGE_KEY));
    afterEach(() => localStorage.removeItem(FIREWORK_STORAGE_KEY));

    it('passes every press on while the show is attached', () => {
      const desk = TestBed.inject(FireworkDeskService), got: Act[] = [];
      desk.launch('hq');
      const off = desk.attach((a) => got.push(a));
      desk.inView.set(true);
      expect(desk.live()).toBe(true);
      for (let i = 0; i < 100; i++) desk.launch('giant');
      off();
      desk.launch('hq');
      expect(got).toEqual(Array(100).fill('giant'));
      expect(desk.live()).toBe(false);
    });

    it('stores the amount, and reads what was stored before there was one', () => {
      const first = TestBed.inject(FireworkDeskService);
      first.begin('newYear', true);
      expect(first.amount()).toBe(1);
      first.setAmount(9);
      expect(first.amount()).toBe(5);
      first.setAmount(0);
      TestBed.resetTestingModule();
      const next = TestBed.inject(FireworkDeskService);
      next.begin('newYear', true);
      expect(next.amount()).toBe(0);
      const { amount: _, ...old } = JSON.parse(localStorage.getItem(FIREWORK_STORAGE_KEY)!);
      localStorage.setItem(FIREWORK_STORAGE_KEY, JSON.stringify({ ...old, tempo: 0.5 }));
      TestBed.resetTestingModule();
      const again = TestBed.inject(FireworkDeskService);
      again.begin('newYear', true);
      expect(again.amount()).toBe(1);
      expect(again.tempo()).toBe(0.5);
    });

    it('remembers its settings for this New Year\'s only', () => {
      const first = TestBed.inject(FireworkDeskService);
      first.begin('newYear', true);
      first.toggle('giant');
      first.setTempo(0.3);
      TestBed.resetTestingModule();
      const again = TestBed.inject(FireworkDeskService);
      again.begin('newYear', true);
      expect(again.on().giant).toBe(false);
      expect(again.tempo()).toBeCloseTo(0.3);
      const saved = JSON.parse(localStorage.getItem(FIREWORK_STORAGE_KEY)!);
      localStorage.setItem(FIREWORK_STORAGE_KEY, JSON.stringify({ ...saved, season: saved.season - 1 }));
      TestBed.resetTestingModule();
      const later = TestBed.inject(FireworkDeskService);
      later.begin('newYear', true);
      expect(later.on().giant).toBe(true);
    });

    it('starts every other holiday in full, and leaves no trace of a preview', () => {
      const desk = TestBed.inject(FireworkDeskService);
      desk.begin('newYear', true);
      desk.toggle('hq');
      const stored = localStorage.getItem(FIREWORK_STORAGE_KEY);
      desk.begin('christmas', false);
      expect(desk.on().hq).toBe(true);
      desk.toggle('giant');
      desk.setTempo(0.5);
      expect(localStorage.getItem(FIREWORK_STORAGE_KEY)).toBe(stored);
      desk.begin('newYear', true);
      expect(desk.on().hq).toBe(false);
      expect(desk.tempo()).toBe(1);
    });
  });
});
