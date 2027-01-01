import { seeded } from '../../../../verse/pages/briefing/planet/planet-world';
import { ACTS, Act } from '../firework-acts';
import { positionAt } from '../firework-physics';
import { KIND, Particle } from '../firework-shells';
import { FireworkShow, ShowView } from '../firework-show';
import { HOLIDAYS, HolidayId } from '../holidays';
import { ParticleRing } from '../particle-ring';
import { Light, writeMotion } from './motion';
import { showOf } from './show-of';

/** The hub at 1920 x 1080 as measured, and an upright phone. */
const DESKTOP: ShowView = { cx: 955, cy: 684 + 1528, r: 1528, w: 1910, h: 1080 };
const PHONE: ShowView = { cx: 195, cy: 560 + 500, r: 500, w: 390, h: 844 };
const OTHERS = HOLIDAYS.filter((h) => h !== 'newYear');

interface Shot { readonly at: number; readonly pinned: boolean; readonly lasting: boolean; readonly parts: Particle[] }
const run = (holiday: HolidayId, seconds: number, v: ShowView, setup?: (s: FireworkShow) => void): Shot[] => {
  const shots: Shot[] = [];
  let now = 0;
  const show = showOf(holiday, (pinned, w, lasting = false) => {
    const parts: Particle[] = [];
    w((p) => parts.push(p));
    shots.push({ at: now, pinned, lasting, parts });
  }, undefined, seeded(11));
  setup?.(show);
  for (; now < seconds; now += 1 / 30) show.step(1 / 30, v);
  return shots;
};
const only = (...acts: Act[]) => (s: FireworkShow): void => {
  for (const a of ACTS) s.on[a] = acts.includes(a);
};

describe('the holidays\' shows', () => {
  it('write only particles the shader and the store can hold', () => {
    for (const holiday of OTHERS) {
      let bad = 0, all = 0;
      for (const v of [DESKTOP, PHONE]) for (const s of run(holiday, 25, v)) for (const p of s.parts) {
        all++;
        const fine = p.life > 0 && p.k > 0 && p.at >= 0 && p.size > 0 && [...p.p, ...p.v, ...p.up, p.vt].every(Number.isFinite) && [...p.c1, ...p.c2].every((c) => c >= 0 && c <= 1);
        if (!fine) bad++;
      }
      expect(all, holiday).toBeGreaterThan(10_000);
      expect(bad, holiday).toBe(0);
    }
  });

  it('never put more into the air per press than they asked room for', () => {
    for (const holiday of OTHERS) for (const act of ['rocket', 'hq', 'giant'] as const) for (let i = 0; i < 12; i++) {
      let n = 0;
      const show = showOf(holiday, (_, w) => w(() => n++), undefined, seeded(i * 31 + 1));
      // Its kinds take turns.
      for (let turn = 0; turn < 6; turn++) {
        n = 0;
        show.fire(act, DESKTOP, turn > 2);
        expect(n, `${holiday} ${act}`).toBeGreaterThan(0);
        expect(n, `${holiday} ${act}`).toBeLessThan(show.cost[act]);
      }
    }
  });

  it('stay affordable when they run by themselves', () => {
    for (const holiday of OTHERS) {
      const sparks = new ParticleRing(90_000, 900_000), drifting = new ParticleRing(4_000, 225_000);
      let clock = 0, peak = 0;
      const show = showOf(holiday, (pinned, w, lasting) => (lasting ? drifting : sparks).write(clock, pinned, (p) => p, w), undefined, seeded(3));
      for (; clock < 60; clock += 1 / 30) {
        show.step(1 / 30, DESKTOP);
        sparks.settle(clock);
        drifting.settle(clock);
        peak = Math.max(peak, sparks.used + drifting.used);
      }
      expect(peak, holiday).toBeLessThan(120_000);
    }
  });

  it('launch rockets while the store for lanterns and snow is full, and the other way round', () => {
    for (const holiday of ['lunar', 'christmas'] as const) {
      const count = (air: { used: number; room: number; drift: number }): { lasting: number; brief: number } => {
        const n = { lasting: 0, brief: 0 };
        const show = showOf(holiday, (_, __, lasting) => void n[lasting ? 'lasting' : 'brief']++, air, seeded(5));
        for (let t = 0; t < 12; t += 1 / 30) show.step(1 / 30, DESKTOP);
        return n;
      };
      const full = count({ used: 0, room: 1e6, drift: 0 }), busy = count({ used: 0, room: 0, drift: 1e6 });
      expect(full.lasting, holiday).toBe(0);
      expect(full.brief, holiday).toBeGreaterThan(3);
      expect(busy.brief, holiday).toBe(0);
      expect(busy.lasting, holiday).toBeGreaterThan(3);
    }
  });

  it('follow the desk\'s amount: nothing by itself at 0, never more than the sky holds at the most', () => {
    for (const holiday of OTHERS) {
      expect(run(holiday, 8, DESKTOP, (s) => (s.amount = 0)), holiday).toEqual([]);
      const ring = new ParticleRing(90_000, 900_000);
      let clock = 0, peak = 0;
      const show = showOf(holiday, (pinned, w) => ring.write(clock, pinned, (p) => p, w), ring, seeded(3));
      show.amount = 5;
      for (; clock < 20; clock += 1 / 30) {
        show.step(1 / 30, DESKTOP);
        ring.settle(clock);
        peak = Math.max(peak, ring.used);
      }
      expect(peak, holiday).toBeLessThan(show.full * 2.2 + 50_000);
    }
  });

  it('keep the large bursts apart, so that nothing strobes the screen', () => {
    for (const holiday of OTHERS) {
      const flashes = run(holiday, 90, DESKTOP, only('giant')).flatMap((s) => s.parts.filter((p) => p.kind === KIND.flash && p.life < 1 && p.size > 0.08).map((p) => s.at + p.at)).sort((a, b) => a - b);
      for (let i = 1; i < flashes.length; i++) expect(flashes[i] - flashes[i - 1], holiday).toBeGreaterThan(1.5);
    }
  });

  it('send nothing large up once the sky is scrolled away', () => {
    for (const holiday of OTHERS) expect(run(holiday, 40, { ...DESKTOP, cy: DESKTOP.r + 80 }, only('giant')), holiday).toEqual([]);
  });

  it('put what stands at the outpost beside what is already there', () => {
    const feet: number[] = [];
    const show = showOf('christmas', (_, w) => {
      const parts: Particle[] = [];
      w((p) => parts.push(p));
      const x = parts.filter((p) => p.kind === KIND.light).map((p) => p.p[0]);
      feet.push((Math.min(...x) + Math.max(...x)) / 2);
    }, undefined, seeded(2));
    only()(show);
    for (let i = 0; i < 5; i++) show.fire('hq', DESKTOP, true);
    expect(feet[0]).toBeCloseTo(0, 2);
    const sorted = [...feet].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i] - sorted[i - 1]).toBeGreaterThan(0.04);
  });

  it('let the lanterns rise, and stop letting go of more when the sky is full of them', () => {
    const shots = run('lunar', 12, DESKTOP, (s) => {
      only()(s);
      for (let i = 0; i < 300; i++) s.press('twinkle');
    });
    const lanterns = shots.flatMap((s) => s.parts.filter((p) => p.kind === KIND.lantern));
    expect(shots.every((s) => s.lasting)).toBe(true);
    expect(lanterns.length).toBeGreaterThan(1_500);
    expect(lanterns.length).toBeLessThan(6_000);
    for (const l of lanterns.slice(0, 200)) expect(positionAt(l, l.life)[1]).toBeGreaterThan(l.p[1]);
  });

  it('let it snow all over the stage from the first moment, until the towns are switched off', () => {
    const flakes = run('christmas', 1, DESKTOP, only('twinkle')).flatMap((s) => s.parts.filter((p) => p.kind === KIND.flake));
    expect(flakes.length).toBeGreaterThan(300);
    const y = flakes.map((p) => DESKTOP.cy - p.p[1] * DESKTOP.r), x = flakes.map((p) => DESKTOP.cx + p.p[0] * DESKTOP.r);
    expect(Math.min(...y)).toBeLessThan(50);
    expect(Math.max(...y)).toBeGreaterThan(900);
    expect(Math.min(...x)).toBeLessThan(60);
    expect(Math.max(...x)).toBeGreaterThan(1_850);
    expect(run('christmas', 5, DESKTOP, only('rocket')).flatMap((s) => s.parts).some((p) => p.kind === KIND.flake)).toBe(false);
  });

  it('cut a movement into pieces that join without a gap', () => {
    const parts: Particle[] = [], pose = (t: number): Light[] => [
      { p: [Math.sin(t), t * 0.1, 0], c: [1, 0, 0], s: 1 },
      { p: [0.5, t * 0.2, 0], c: [0, 1, 0], s: 2 },
    ];
    writeMotion(4, 20, pose, (p) => parts.push(p), 1);
    for (let t = 0.0113; t < 4; t += 0.037) {
      const alive = parts.filter((p) => p.at <= t + 1 && t + 1 < p.at + p.life);
      expect(alive.length).toBe(2);
      for (const q of pose(t)) {
        const p = alive.find((o) => o.size === q.s)!, at = positionAt(p, t + 1 - p.at);
        for (let i = 0; i < 3; i++) expect(Math.abs(at[i] - q.p[i])).toBeLessThan(0.002);
      }
    }
    // The one that flies straight on needs a single piece.
    expect(parts.filter((p) => p.size === 2).length).toBe(1);
  });
});
