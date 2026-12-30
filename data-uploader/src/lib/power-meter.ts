/**
 * How much of the allowed power a step really used, and what held it back.
 *
 * The step event only knew the preset at its END. A run that went on "Gaming"
 * for hours and was switched to "Volle Leistung" shortly before it finished
 * read as a slow full-power run (2026-12-29). The meter is fed the dock's
 * one-second samples while a sidecar runs and averages them, so the event says
 * what was allowed over the whole step, what was used, and why it was not more.
 *
 * Pure: the sampling stays in `main/resources.ts`.
 */

import type { PresetId, ResourceLimits, ResourceSample } from './resource-limits.js';

/**
 * Why the step did not go faster:
 *  - `cpu_limit`      it used what the CPU limit allows
 *  - `disk_limit`     the disk budget paused it for a good part of the time
 *  - `pc_busy`        other programs had the CPU, the step runs behind them
 *  - `single_thread`  it works on one core, more power cannot help
 *  - `waiting`        it hardly computed at all (disk, memory, a tool it waits for)
 *  - `partly_parallel` more than one core, still well below the limit
 */
export type LimitedBy = 'cpu_limit' | 'disk_limit' | 'pc_busy' | 'single_thread' | 'waiting' | 'partly_parallel';

export interface PowerSummary {
  /** The preset in effect for most of the step ('custom' = own mix). */
  preset: string;
  /** How often the operator changed the limits while it ran. */
  limitChanges: number;
  cpuLimitPct: number;
  cpuUsedPct: number;
  /** Used CPU as a share of the allowed CPU. */
  cpuShareOfLimitPct: number;
  /** CPU of everything on the PC, this step included. */
  pcCpuPct: number;
  /** Share of the time the disk budget paused the step. */
  heldBackPct: number;
  gpuUsedPct: number | null;
  ramUsedMb: number;
  limitedBy: LimitedBy;
}

/** Fewer samples than this say nothing about a step. */
const MIN_SAMPLES = 10;

export class PowerMeter {
  private n = 0;
  private limit = 0;
  private used = 0;
  private pc = 0;
  private held = 0;
  private ram = 0;
  private gpu = 0;
  private gpuN = 0;
  private changes = 0;
  private last: string | null = null;
  private readonly presets = new Map<string, number>();

  constructor(private readonly cores: number) {}

  add(s: ResourceSample, limits: ResourceLimits, preset: PresetId | null): void {
    if (!s.running) return;
    this.n += 1;
    this.limit += limits.cpuPct;
    this.used += s.cpuRunPct;
    this.pc += s.cpuTotalPct;
    this.held += s.heldBack;
    this.ram += s.ramRunMb;
    if (s.gpu) {
      this.gpu += s.gpu.runLoadPct;
      this.gpuN += 1;
    }
    const id = preset ?? 'custom';
    this.presets.set(id, (this.presets.get(id) ?? 0) + 1);
    const now = `${id}|${limits.cpuPct}|${limits.gpuPct}|${limits.ramMb}`;
    if (this.last !== null && this.last !== now) this.changes += 1;
    this.last = now;
  }

  summary(): PowerSummary | null {
    if (this.n < MIN_SAMPLES) return null;
    const avg = (sum: number): number => Math.round((sum / this.n) * 10) / 10;
    const cpuLimitPct = avg(this.limit);
    const cpuUsedPct = avg(this.used);
    const pcCpuPct = avg(this.pc);
    const share = cpuLimitPct > 0 ? Math.round((cpuUsedPct / cpuLimitPct) * 100) : 0;
    const heldBackPct = Math.round((this.held / this.n) * 100);
    return {
      preset: [...this.presets.entries()].sort((a, b) => b[1] - a[1])[0]![0],
      limitChanges: this.changes,
      cpuLimitPct,
      cpuUsedPct,
      cpuShareOfLimitPct: share,
      pcCpuPct,
      heldBackPct,
      gpuUsedPct: this.gpuN > 0 ? Math.round((this.gpu / this.gpuN) * 10) / 10 : null,
      ramUsedMb: Math.round(this.ram / this.n),
      limitedBy: limitedBy(share, heldBackPct, pcCpuPct, (cpuUsedPct / 100) * this.cores),
    };
  }
}

function limitedBy(sharePct: number, heldBackPct: number, pcCpuPct: number, coresUsed: number): LimitedBy {
  if (heldBackPct >= 25) return 'disk_limit';
  if (sharePct >= 75) return 'cpu_limit';
  if (pcCpuPct >= 90) return 'pc_busy';
  if (coresUsed < 0.5) return 'waiting';
  if (coresUsed <= 1.3) return 'single_thread';
  return 'partly_parallel';
}

/** Flat columns for the telemetry event. */
export function powerProps(p: PowerSummary | null): Record<string, number | string | null> {
  if (!p) return {};
  return {
    perf_preset: p.preset,
    limit_changes: p.limitChanges,
    cpu_limit_avg_pct: p.cpuLimitPct,
    cpu_used_pct: p.cpuUsedPct,
    cpu_used_of_limit_pct: p.cpuShareOfLimitPct,
    pc_cpu_pct: p.pcCpuPct,
    held_back_pct: p.heldBackPct,
    gpu_used_pct: p.gpuUsedPct,
    ram_used_mb: p.ramUsedMb,
    limited_by: p.limitedBy,
  };
}
