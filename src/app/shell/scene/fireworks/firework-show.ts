import type { Vec3 } from '../../../verse/pages/briefing/planet/planet-world';
import { Burst, COLOURS, Emit, GOLD, Rgb, SILVER, ShellPlan, ShellType, writeFountain, writeShell, writeTownGlow, writeTwinkle } from './firework-shells';
import { scale } from './firework-physics';
import { ACTS, Act } from './firework-acts';

/** The planet on the stage, in CSS pixels of the canvas. */
export interface ShowView {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly w: number;
  readonly h: number;
}

type Timing = Readonly<Record<Act, readonly [number, number]>>;
type Costs = Readonly<Record<Act, number>>;

/** Seconds between two launches of an act: [shortest, longest]. */
const PACE: Readonly<Record<Act, readonly [number, number]>> = {
  twinkle: [0.012, 0.045],
  rocket: [0.45, 1.25],
  hq: [4.5, 8.5],
  giant: [7, 13],
};
/**
 * How many times as often each act launches on 1 January: a good ten giants in the air at once, the
 * outpost never pauses. (At full density; lighter devices get a smaller share of the extra.)
 */
const NEW_DAY: Readonly<Record<Act, number>> = { twinkle: 6, rocket: 7, hq: 8, giant: 24 };
/** On 1 January whole quarters celebrate on top, so many a second: a pool of light and a few pops over it. */
const QUARTERS = 34;
const QUARTER_POPS = 7;
/** Seconds a quarter's light lasts; its pops spread over most of it. */
const QUARTER_S = 3;
/** Above this many times `full` a crowded show launches nothing large by itself; the rest of the room is the reader's. */
const CROWD_MAX = 2.2;
/** So long after the reader's last launch the sky is the show's own again. */
const HAND_S = 12;
/** First launch of each act after the curtain: the show builds up instead of starting at full blast. */
const OPENING: Readonly<Record<Act, number>> = { twinkle: 0.2, rocket: 0.9, hq: 2.2, giant: 4.2 };

/** Where the giants may open: left, centre, right (share of the stage's width). Never twice the same in a row. */
const LANES: readonly (readonly [number, number])[] = [[0.08, 0.3], [0.38, 0.62], [0.7, 0.9]];

/** What one launch of an act may put into the air at most (particles, at full density). */
export const COST: Readonly<Record<Act, number>> = { twinkle: 4_000, rocket: 10_000, hq: 30_000, giant: 34_000 };
/** Presses let off per step: a pile of them must not block a frame. */
const PER_STEP: Readonly<Record<Act, number>> = { twinkle: 40, rocket: 4, hq: 1, giant: 1 };
/** With this many particles in the air every further shell gets fewer sparks, down to THIN_MIN of them. */
const THIN_MIN = 0.2;

/** A town lit by hand: a burst of pops at once, then it celebrates on. Many of them light up the planet. */
interface Town {
  readonly x: number;
  readonly d: number;
  readonly colours: readonly [Rgb, Rgb];
  age: number;
  due: number;
  glow: number;
}
const TOWN_S = 45;
const TOWN_BURST_S = 1.4;
/** Above this many towns they share the pops, so that the sky stays affordable. */
const TOWNS_FULL = 400;

/** The colours proper, without the gold and silver that tails and flashes bring anyway. */
const VIVID = COLOURS.filter((c) => c !== GOLD && c !== SILVER);

/** Hands a launch's particles over; `pinned` ones stand with the outpost instead of turning with the planet, `lasting` ones drift for many seconds. */
export type Launch = (pinned: boolean, write: (emit: Emit) => void, lasting?: boolean) => void;

/** What the show has to know about the sky it fills (FireworkRenderer, ParticleRing). */
export interface Air {
  readonly used: number;
  readonly room: number;
  /** Room for `lasting` launches, when they are kept apart. */
  readonly drift?: number;
}

/** What tells one rocket from the next, before the show has found its place and colours. */
export type RocketPlan = Omit<ShellPlan, 'from' | 'up' | 'lean' | 'c1' | 'c2' | 'glare'> & { lean: number };
export interface RocketExtras {
  readonly delay?: number;
  readonly lean?: Vec3;
  readonly colours?: readonly [Rgb, Rgb];
  readonly upright?: boolean;
}

/**
 * Decides what goes up when, and where. Free of the DOM and of the clock: it is stepped with the
 * time that passed and the planet's place on the stage.
 *
 * This is New Year's. The other holidays (holidays/) are the same show with the same four acts and
 * the same bookkeeping; each puts its own things into the acts by overriding the protected methods.
 */
export class FireworkShow {
  /** Acts that may launch by themselves; what is pressed goes up either way. */
  readonly on: Record<Act, boolean> = { twinkle: true, rocket: true, hq: true, giant: true };
  /** 0..1: how many particles a shell gets. Lowered on small or slow devices. */
  density = 1;
  /** Particles in the air up to which every shell is drawn in full. */
  full = 180_000;
  /** The device cannot keep up: what is pressed waits until the sky has cleared a little. */
  strained = false;
  /** How many times the day's own number goes up by itself (0 = nothing, 1 = as the day has it). Not what is pressed. */
  amount = 1;
  /** 1 January: continuous fire. May change while the show runs. */
  newDay = false;
  private readonly pressed: Record<Act, number> = { twinkle: 0, rocket: 0, hq: 0, giant: 0 };
  private towns: Town[] = [];
  private lit = 0;
  /** Large bursts of the last moments; the more, the softer each one flashes. */
  private crowd = 0;
  private readonly wait: Record<Act, number> = { ...this.opening };
  private lane = -1;
  private quarterDue = 0;
  private spot = 0;
  private sinceHand = Infinity;
  private hot: { x: number; d: number; left: number }[] = [];

  constructor(protected readonly launch: Launch, protected readonly rnd: () => number = Math.random, protected readonly air: Air = { used: 0, room: Infinity }) {}

  /** Seconds between two launches of an act. */
  protected get pace(): Timing {
    return PACE;
  }
  protected get opening(): Costs {
    return OPENING;
  }
  /** The most one launch of an act writes; it waits until that much room is left. */
  get cost(): Costs {
    return COST;
  }
  /** 0..1: how full a launch may be right now. A crowded sky needs fewer sparks per shell to look full. */
  protected get fill(): number {
    const thin = Math.min(1, this.full / Math.max(1, this.air.used));
    return this.density * Math.max(THIN_MIN, this.busy ? thin * thin : thin);
  }

  /** The reader's own launch. Every press counts: what finds no room right now goes up as soon as there is some. */
  press(act: Act): void {
    this.pressed[act]++;
  }

  /** Forgets the presses of an act that still wait, and lets its towns go to sleep. */
  hush(act: Act): void {
    this.pressed[act] = 0;
    if (act === 'twinkle') this.towns = [];
  }

  /** Presses that still wait for room. */
  get waiting(): number {
    return ACTS.reduce((n, a) => n + this.pressed[a], 0);
  }

  /** The reader's own launches fill the sky at the moment. */
  get joined(): boolean {
    return this.towns.length > 0 || this.sinceHand < HAND_S;
  }

  /** More goes up by itself than on 31 December: shells are thinned sooner, so that it stays affordable. */
  private get busy(): boolean {
    return this.newDay || this.amount > 1;
  }

  /** How many times as often as on 31 December an act launches by itself. */
  private rate(act: Act): number {
    return this.amount * (this.newDay ? 1 + (NEW_DAY[act] - 1) * this.density : 1);
  }

  step(dt: number, v: ShowView): void {
    this.sinceHand += dt;
    this.crowd *= Math.exp(-dt / 1.2);
    this.release(v);
    this.celebrate(dt, v);
    this.ambient(dt, v);
    for (const act of ACTS) {
      const rate = this.rate(act), many = Math.max(1, rate);
      this.wait[act] -= dt * rate;
      // After a stall a few launches may be due at once; never more than a handful.
      for (let i = 0; i < 8 * many && this.wait[act] <= 0; i++) {
        const [a, b] = this.pace[act];
        this.wait[act] = Math.max(this.wait[act], -0.1 * many) + a + this.rnd() * (b - a);
        if (this.on[act] && this.fits(act) && !this.crowded(act)) this.fire(act, v);
      }
    }
    if (this.newDay && this.on.twinkle) this.quarters(dt, v);
  }

  /** The show's own launches leave room for the reader's. The planet never goes dark for it: its pops cost next to nothing. */
  private crowded(act: Act): boolean {
    return this.busy && act !== 'twinkle' && this.air.used > this.full * CROWD_MAX;
  }

  /** What a holiday has in the air all the time, beside its acts. New Year's has nothing. */
  protected ambient(_dt: number, _v: ShowView): void {}

  fire(act: Act, v: ShowView, byHand = false): void {
    if (v.r <= 0 || v.w <= 0) return;
    if (act === 'twinkle' && byHand) this.town();
    else if (act === 'twinkle') this.twinkle(v);
    else if (act === 'rocket') this.rocket(v, byHand);
    else if (act === 'hq') this.salute(v, byHand);
    else this.giant(v, byHand);
  }

  /** How much more fits where a launch goes: a sky full of lanterns or snow never holds back a rocket. */
  protected roomFor(lasting: boolean): number {
    return lasting ? (this.air.drift ?? this.air.room) : this.air.room;
  }

  private fits(act: Act): boolean {
    return this.roomFor(act === 'twinkle' && this.popsLast) >= this.cost[act] && !(this.strained && this.air.used > this.full);
  }

  private release(v: ShowView): void {
    if (v.r <= 0 || v.w <= 0) return;
    for (const act of ACTS) {
      for (let i = 0; i < PER_STEP[act] && this.pressed[act] > 0 && this.fits(act); i++) {
        this.pressed[act]--;
        this.sinceHand = 0;
        this.fire(act, v, true);
      }
    }
  }

  /** One more town, spread evenly (R2 sequence): after enough presses the whole visible planet is lit. */
  private town(): void {
    if (!this.lit) this.lit = 1 + Math.floor(this.rnd() * 1000);
    const n = this.lit++;
    this.towns.push({ x: (n * 0.7548776662466927) % 1, d: ((n * 0.5698402909980532) % 1) ** 1.25, colours: this.pair(), age: 0, due: 1, glow: 0 });
  }

  private celebrate(dt: number, v: ShowView): void {
    if (!this.towns.length || this.roomFor(this.popsLast) < this.cost.twinkle) return;
    const { rnd } = this, { unit } = this.room(v), share = Math.min(1, TOWNS_FULL / this.towns.length);
    this.launch(false, (emit) => {
      for (const t of this.towns) {
        const rest = 1 - t.age / TOWN_S;
        t.due += dt * (t.age < TOWN_BURST_S ? 26 : (0.6 + 2.6 * rest) * share);
        t.age += dt;
        t.glow -= dt;
        if (t.glow <= 0) {
          t.glow = 0.8 + rnd() * 0.4;
          writeTownGlow(this.site(v, t.x, Math.max(0.01, t.d)), unit * 0.1, scale(t.colours[0], 0.4 + 0.45 * rest), emit);
        }
        for (; t.due >= 1; t.due--) {
          const a = rnd() * 6.28, r = 0.028 * Math.sqrt(rnd());
          const at = this.site(v, t.x + Math.cos(a) * r, Math.max(0.004, Math.min(1, t.d + Math.sin(a) * r * 2.2)));
          this.pop(at, (0.0035 + 0.0095 * rnd() ** 2) * unit, t.colours[rnd() < 0.7 ? 0 : 1], emit);
        }
      }
    }, this.popsLast);
    if (this.towns[0].age >= TOWN_S) this.towns = this.towns.filter((t) => t.age < TOWN_S);
  }

  /** 1 January: quarter after quarter lights up, spread evenly (R2 sequence), so that no part of the planet stays dark. */
  private quarters(dt: number, v: ShowView): void {
    if (v.r <= 0 || v.w <= 0) return;
    const { rnd } = this, { unit } = this.room(v);
    this.quarterDue = Math.min(this.quarterDue + dt * QUARTERS * this.density * this.amount, QUARTERS);
    for (; this.quarterDue >= 1; this.quarterDue--) {
      if (!this.fits('twinkle')) continue;
      if (!this.spot) this.spot = 1 + Math.floor(rnd() * 1000);
      const n = this.spot++, x = (n * 0.7548776662466927) % 1, d = Math.max(0.01, ((n * 0.5698402909980532) % 1) ** 1.25);
      const colours = this.pair();
      this.launch(false, (emit) => {
        // Above the day's own number the pools only overlap: fewer of them, dearer than any spark.
        if (this.amount <= 1 || rnd() < 1 / this.amount) {
          const at = this.site(v, x, d), light = scale(colours[0], 0.6 + 0.4 * rnd());
          // Renewed once, as over a town lit by hand: the pool swells instead of only fading.
          for (const delay of [0, 0.7]) writeTownGlow(at, unit * 0.1, light, (q) => emit({ ...q, at: q.at + delay }));
        }
        for (let i = 0; i < QUARTER_POPS; i++) {
          const a = rnd() * 6.28, r = 0.04 * Math.sqrt(rnd()), delay = rnd() * QUARTER_S * 0.8;
          const at = this.site(v, x + Math.cos(a) * r, Math.max(0.004, Math.min(1, d + Math.sin(a) * r * 2.2)));
          writeTwinkle(at, at, (0.0035 + 0.0095 * rnd() ** 2) * unit, colours[rnd() < 0.7 ? 0 : 1], rnd, (q) => emit({ ...q, at: q.at + delay }), true);
        }
      });
    }
  }

  /** Free sky above the planet's top, and the shorter side of the stage, both in planet radii. */
  protected room(v: ShowView): { sky: number; unit: number } {
    return { sky: (v.cy - v.r) / v.r, unit: Math.min(v.w, v.h) / v.r };
  }

  /**
   * The point of the visible surface at stage position `x` (0..1 of the width), `d` of the way from
   * the horizon (0) down to the stage's lower edge (1). Below 0 it lies behind the horizon.
   */
  protected site(v: ShowView, x: number, d: number): Vec3 {
    const nx = Math.max(-0.985, Math.min(0.985, (x * v.w - v.cx) / v.r));
    const top = Math.sqrt(1 - nx * nx);
    if (d <= 0) {
      const back = Math.min(0.6, -d);
      return [nx, top * Math.cos(back), -top * Math.sin(back)];
    }
    const bottom = Math.max(-top, Math.min(top - 0.02, (v.cy - v.h) / v.r));
    const ny = top - (top - bottom) * d;
    return [nx, ny, Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))];
  }

  protected pick<T>(list: readonly T[]): T {
    return list[Math.min(list.length - 1, Math.floor(this.rnd() * list.length))];
  }

  /** The two colours of a shell or a town. */
  protected pair(): readonly [Rgb, Rgb] {
    const a = this.pick(this.rnd() < 0.75 ? VIVID : COLOURS), b = this.pick(COLOURS);
    return [a, a === b ? (a === GOLD ? SILVER : GOLD) : b];
  }

  /** The colour of a pop over a town. */
  protected hue(): Rgb {
    return this.rnd() < 0.4 ? this.pick([GOLD, SILVER]) : this.pick(COLOURS);
  }

  /** The small things over the towns stay in the air for long. */
  protected readonly popsLast: boolean = false;

  /** One small thing over a town, `radius` planet radii large; `sparse` when very many go up. */
  protected pop(at: Vec3, radius: number, colour: Rgb, emit: Emit, sparse = false): void {
    writeTwinkle(at, at, radius, colour, this.rnd, emit, sparse);
  }

  /** All over the world at once; for a few seconds each, some regions celebrate harder than the rest. */
  protected twinkle(v: ShowView): void {
    const { rnd } = this;
    this.hot = this.hot.filter((h) => --h.left > 0);
    while (this.hot.length < 7) this.hot.push({ x: rnd(), d: rnd() ** 1.4, left: 20 + rnd() * 90 });
    let x = rnd(), d = rnd() ** 1.3;
    if (rnd() < 0.55) {
      const h = this.pick(this.hot), a = rnd() * 6.28, r = 0.05 * Math.sqrt(rnd());
      x = h.x + Math.cos(a) * r;
      d = h.d + Math.sin(a) * r * 1.6;
    }
    const at = this.site(v, x, Math.max(0.004, Math.min(1, d)));
    // Few large ones among many tiny ones.
    const radius = (0.0028 + 0.0085 * rnd() ** 3) * this.room(v).unit;
    const colour = this.hue();
    this.launch(false, (emit) => this.pop(at, radius, colour, emit, this.busy), this.popsLast);
  }

  /** A rocket that clears the atmosphere: big enough to see how its shell is built. */
  /** What may burst above the atmosphere, for the large and for the small rockets, and what a press of the reader's sends up. */
  protected shells(big: boolean, _byHand: boolean): readonly (ShellType | Burst)[] {
    return big ? ['peony', 'chrysanthemum', 'willow', 'palm', 'ring', 'crossette', 'crackle'] : ['peony', 'peony', 'chrysanthemum', 'willow', 'palm', 'ring', 'crackle'];
  }

  protected rocket(v: ShowView, byHand: boolean): void {
    const { rnd } = this, { unit } = this.room(v);
    const big = rnd() < (byHand ? 0.6 : 0.3);
    const at = this.site(v, 0.03 + rnd() * 0.94, big ? rnd() * 0.3 - 0.1 : rnd() ** 1.5 * 0.8 - 0.04);
    const radius = unit * (big ? 0.07 + rnd() * 0.045 : 0.026 + rnd() * 0.03);
    const height = unit * (big ? 0.17 + rnd() * 0.13 : 0.06 + rnd() * 0.08);
    this.shell(v, at, { height, radius, ...typed(this.pick(this.shells(big, byHand))), climb: big ? 1.7 + rnd() * 0.5 : 1.05 + rnd() * 0.4, stars: big ? 110 : 56, sparks: big ? 26 : 13, exhaust: big ? 800 : 280, size: big ? 1.9 : 1.35, burn: big ? 2 + rnd() * 0.5 : 1.25 + rnd() * 0.4, lean: 0.12 }, false);
  }

  /** Half the width of the outpost, in planet radii. Phones draw it at twice its size (shell-scene.component.scss). */
  protected pad(v: ShowView): number {
    return v.w <= 720 ? 0.075 : 0.04;
  }

  /** The outpost's own salute: a fan of rockets from its pads, now and then over two fountains. */
  protected salute(v: ShowView, _byHand: boolean): void {
    const { rnd } = this, { unit, sky } = this.room(v);
    const n = 3 + Math.floor(rnd() * 5), fan = 0.35 + rnd() * 0.5, sweep = rnd() < 0.5 ? 1 : -1, gap = rnd() < 0.3 ? 0 : 0.13 + rnd() * 0.12;
    const type = this.pick<ShellType>(['peony', 'chrysanthemum', 'willow', 'crackle', 'palm', 'ring']), colours = this.pair();
    const pad = this.pad(v);
    for (let i = 0; i < n; i++) {
      const k = (i / (n - 1)) * 2 - 1;
      const x = k * pad * 0.8, at: Vec3 = [x, Math.sqrt(1 - x * x) + 0.004, 0];
      const height = Math.min(unit * (0.17 + rnd() * 0.05 + 0.07 * (1 - k * k)), Math.max(0.05, sky * 0.72));
      const plan = { height, radius: unit * (0.036 + rnd() * 0.02), type, climb: 1.25 + rnd() * 0.2, stars: 72, sparks: 16, exhaust: 480, size: 1.45, burn: 1.5 + rnd() * 0.3, lean: 0 };
      this.shell(v, at, plan, true, { delay: gap * (sweep > 0 ? i : n - 1 - i), lean: [k * fan * height, 0, 0], colours: i % 2 ? [colours[1], colours[0]] : colours });
    }
    if (rnd() < 0.45) {
      const colour = this.pick([GOLD, SILVER]);
      for (const side of [-1, 1]) {
        const x = side * pad * 0.95;
        this.launch(true, (emit) => writeFountain([x, Math.sqrt(1 - x * x), 0], [0, 1, 0], unit * 0.05, 3.2, Math.round(520 * this.density), colour, rnd, emit));
      }
    }
  }

  /** What the giants may be. */
  protected giants(): readonly (ShellType | Burst)[] {
    return ['chrysanthemum', 'chrysanthemum', 'peony', 'peony', 'willow', 'palm', 'ring', 'crossette'];
  }

  /** How high in the free sky a giant opens (share of it), and how large. */
  protected giantSize(v: ShowView, unit: number, sky: number): { rise: number; radius: number } {
    const { rnd } = this, rise = 0.6 + rnd() * 0.24;
    // On an upright phone the width is the short side: there they may fill more of it.
    return { rise, radius: Math.min(unit * (0.19 + rnd() * 0.1) * (v.h > v.w ? 1.35 : 1), sky * 0.5) };
  }

  /** Where the next giant opens (share of the stage's width): left, centre or right, never twice the same in a row. */
  protected giantLane(_v: ShowView): number {
    const { rnd } = this;
    this.lane = this.lane < 0 ? Math.floor(rnd() * LANES.length) : (this.lane + 1 + Math.floor(rnd() * (LANES.length - 1))) % LANES.length;
    const [a, b] = LANES[this.lane];
    return a + rnd() * (b - a);
  }

  /** One of the few giants: from behind the horizon up to the sun's height, left, right or in the middle. */
  protected giant(v: ShowView, byHand: boolean): void {
    const { rnd } = this, { unit, sky: free } = this.room(v);
    if (free < unit * 0.3 && !byHand) return; // scrolled down: no sky to open in
    const sky = Math.max(free, unit * 0.3);
    const at = this.site(v, this.giantLane(v), -0.02 - rnd() * 0.1);
    // The climb starts a little behind and below the visible horizon and ends at the chosen share of the sky.
    const { rise, radius } = this.giantSize(v, unit, sky);
    const height = Math.max(0.1, 1 + sky * rise - at[1]);
    this.shell(v, at, { height, radius, ...typed(this.pick(this.giants())), climb: 2.7 + rnd() * 0.5, stars: 200, sparks: 54, exhaust: 2200, size: 2.5, burn: 3 + rnd() * 0.7, lean: 0.07 }, false, { upright: true });
  }

  protected shell(v: ShowView, at: Vec3, p: RocketPlan, pinned: boolean, o: RocketExtras = {}): void {
    const { rnd } = this, [c1, c2] = o.colours ?? this.pair();
    const density = this.fill;
    // The giants fly straight up the screen, so one from the side does not leave the stage.
    const up: Vec3 = o.upright || pinned ? [0, 1, 0] : at;
    const lean = o.lean ?? scale([rnd() * 2 - 1, 0, 0], p.lean * p.height);
    const plan: ShellPlan = {
      ...p, from: at, up, lean, c1, c2, glare: 1 / (1 + 0.6 * this.crowd),
      stars: Math.max(12, Math.round(p.stars * (0.5 + 0.5 * density))),
      sparks: Math.max(3, Math.round(p.sparks * density)),
      exhaust: Math.max(30, Math.round(p.exhaust * density)),
    };
    // Bursts that pile up melt into a steady shine instead of flashing the whole screen.
    this.crowd += (p.radius / (0.2 * this.room(v).unit)) ** 2;
    const delay = o.delay ?? 0;
    this.launch(pinned, (emit) => writeShell(plan, rnd, delay ? (q) => emit({ ...q, at: q.at + delay }) : emit));
  }
}

/** A shell of the standard kinds, or one that opens in its own way. */
export const typed = (t: ShellType | Burst): { type: ShellType; burst?: Burst } => (typeof t === 'string' ? { type: t } : { type: 'peony', burst: t });
