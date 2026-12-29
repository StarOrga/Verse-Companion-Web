import { humanizeClassName } from '../../codex/codex-format';

/** What an own ship is called: the name its owner gave it, else its type. */
export function shipNameOf(s: { customName?: string | null; shipClassName: string }): string {
  return s.customName || humanizeClassName(s.shipClassName);
}

/** The type split into its maker's code and the bare name ("AEGS", "Avenger Titan"); a name without a code stays whole. */
export function shipTypeOf(shipClassName: string): { maker: string | null; type: string } {
  const full = humanizeClassName(shipClassName);
  const m = /^([A-Z]{3,4})\s+(.+)$/.exec(full);
  return m ? { maker: m[1], type: m[2] } : { maker: null, type: full };
}
