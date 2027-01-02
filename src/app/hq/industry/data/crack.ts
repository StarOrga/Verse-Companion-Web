/**
 * "Can your crew crack this rock?" The formula is NOT official. Players worked it out, and the public calculators
 * agree on its shape:
 *
 *   power needed = 0.2 x mass / (1 - resistance)
 *
 * The resistance of the rock is multiplied by every modifier of every laser, module and gadget; the power of the
 * lasers adds up, a module multiplies the power of its own laser. Their constants differ by up to 15 %, which is the
 * band that reads "tight" here instead of pretending to know. The values of lasers, modules and gadgets are game data.
 * Pure.
 */
export const POWER_PER_MASS = 0.2;
export const FORMULA_SPREAD = 0.15;

/** Percent changes of a part: -25 = 25 % less. */
export interface CrackModifier {
  readonly resistance: number;
  readonly instability: number;
}
export interface MiningLaser extends CrackModifier {
  readonly className: string;
  readonly name: string;
  readonly size: number | null;
  readonly power: number;
  readonly window: number;
  readonly moduleSlots: number;
  /** Class name of the one ship it fits (a bespoke head), else null. */
  readonly onlyFor: string | null;
}
export interface MiningModule extends CrackModifier {
  readonly className: string;
  readonly name: string;
  /** Has to be switched on and lasts some seconds. */
  readonly active: boolean;
  /** Factor on the power of its own laser. */
  readonly power: number;
  readonly window: number;
}
export interface MiningGadget extends CrackModifier {
  readonly className: string;
  readonly name: string;
  readonly window: number;
}

export interface LaserHead {
  readonly laser: MiningLaser | null;
  readonly modules: readonly (MiningModule | null)[];
}
export interface Rig {
  readonly heads: readonly LaserHead[];
  readonly gadget: MiningGadget | null;
}
/** As the scan shows it: mass, resistance in percent, instability. */
export interface Rock {
  readonly mass: number | null;
  readonly resistance: number | null;
  readonly instability: number | null;
}
export type CrackVerdict = 'yes' | 'tight' | 'no';

export interface CrackAnswer {
  readonly verdict: CrackVerdict;
  readonly ratio: number;
  readonly power: number;
  /** Null = nothing gets through at all. */
  readonly needed: number | null;
  readonly missing: number | null;
  readonly resistancePct: number;
  /** The heaviest rock of this resistance the rig still has the power for. */
  readonly maxMass: number;
  readonly instability: number | null;
  readonly reason: 'resistance' | 'power' | null;
  /** The answer without switched-on modules, when there are any and it differs. */
  readonly withoutActive: CrackVerdict | null;
  /** Gadgets that would turn the answer, best first. */
  readonly helps: readonly { readonly gadget: MiningGadget; readonly verdict: CrackVerdict }[];
  /** How many of the same rig it would take together; null when one is enough or nobody could. */
  readonly rigsNeeded: number | null;
}

const factor = (percent: number): number => 1 + percent / 100;

/** What a set of laser heads can do together; `active` = count the modules that have to be switched on. */
export function rigPower(rig: Rig, active = true): { power: number; resistance: number; instability: number; hasActive: boolean } {
  let power = 0;
  let resistance = rig.gadget ? factor(rig.gadget.resistance) : 1;
  let instability = rig.gadget ? factor(rig.gadget.instability) : 1;
  let hasActive = false;
  for (const head of rig.heads) {
    if (!head.laser) continue;
    let p = head.laser.power;
    resistance *= factor(head.laser.resistance);
    instability *= factor(head.laser.instability);
    for (const m of head.modules) {
      if (!m) continue;
      if (m.active) hasActive = true;
      if (m.active && !active) continue;
      p *= m.power || 1;
      resistance *= factor(m.resistance);
      instability *= factor(m.instability);
    }
    power += p;
  }
  return { power, resistance, instability, hasActive };
}

const verdictOf = (ratio: number): CrackVerdict => (ratio >= 1 + FORMULA_SPREAD ? 'yes' : ratio >= 1 / (1 + FORMULA_SPREAD) ? 'tight' : 'no');

function judge(mass: number, resistancePct: number, rig: Rig, active = true) {
  const sum = rigPower(rig, active);
  // A negative resistance already helps; a modifier does not make it better, so the answer stays careful.
  const resistance = resistancePct > 0 ? (resistancePct / 100) * sum.resistance : resistancePct / 100;
  const needed = resistance >= 1 ? Infinity : (POWER_PER_MASS * mass) / (1 - resistance);
  const ratio = sum.power / needed;
  return { ...sum, resistancePct: resistance * 100, needed, ratio, verdict: verdictOf(ratio) };
}

/** The answer for one rock; null without a mass, a resistance or a laser: an empty field is not 0 %. */
export function crackRock(rock: Rock, rig: Rig, gadgets: readonly MiningGadget[] = []): CrackAnswer | null {
  if (rock.mass === null || !(rock.mass > 0) || rock.resistance === null || !rig.heads.some((h) => h.laser)) return null;
  const { mass, resistance } = rock;
  const now = judge(mass, resistance, rig);
  const passive = now.hasActive ? judge(mass, resistance, rig, false) : null;
  const finite = Number.isFinite(now.needed);
  return {
    verdict: now.verdict,
    ratio: now.ratio,
    power: now.power,
    needed: finite ? now.needed : null,
    missing: finite ? Math.max(0, now.needed - now.power) : null,
    resistancePct: now.resistancePct,
    maxMass: now.resistancePct >= 100 ? 0 : (now.power * (1 - now.resistancePct / 100)) / POWER_PER_MASS,
    instability: rock.instability !== null && rock.instability > 0 ? rock.instability * now.instability : null,
    reason: now.verdict === 'yes' ? null : now.resistancePct >= 100 ? 'resistance' : 'power',
    withoutActive: passive && passive.verdict !== now.verdict ? passive.verdict : null,
    helps: now.verdict === 'yes'
      ? []
      : gadgets
          .filter((g) => g.resistance < 0 && g.className !== rig.gadget?.className)
          .map((gadget) => ({ gadget, ...judge(mass, resistance, { ...rig, gadget }) }))
          .filter((t) => t.verdict !== 'no' && t.ratio > now.ratio)
          .sort((a, b) => b.ratio - a.ratio)
          .slice(0, 2)
          .map(({ gadget, verdict }) => ({ gadget, verdict })),
    rigsNeeded: now.verdict === 'yes' || !finite ? null : Math.ceil((now.needed * (1 + FORMULA_SPREAD)) / now.power),
  };
}
