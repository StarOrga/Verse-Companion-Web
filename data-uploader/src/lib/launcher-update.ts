/**
 * Is the RSI launcher still writing an install?
 *
 * The launcher patches `Data.p4k` in place and writes the new
 * `build_manifest.id` minutes BEFORE the archive is complete (2026-12-29:
 * manifest 10:29:59, last archive write 10:33:40). A scan in that window sees
 * the new build number on half-patched data, so the manifest alone cannot say
 * "ready". The launcher's own log can:
 *
 *   [Pipeline] Installing Star Citizen LIVE 5.0.0-live.13486822 at C:\\… (type: update, …)
 *   [PatcherPhase] Delta update completed (SC LIVE 5.0.0-live.13486822) in C:\\…
 *   [ShaderCompilationPhase] Compiling shaders for SC LIVE: …
 *
 * The shader step that follows takes up to an hour but no longer touches the
 * game data, so the install counts as ready from the second line on.
 *
 * Pure: `discovery.ts` reads the log and asks whether the launcher runs.
 */

/** An install that logged no end after this long is not waited for. */
export const MAX_UPDATE_MS = 12 * 60 * 60_000;

function normalize(path: string): string {
  return path.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
}

/**
 * True when the newest launcher install of `channel` below `gameRoot` (the
 * `StarCitizen` folder) has started and not yet finished writing game data.
 */
export function updateUnfinished(log: string, channel: string, gameRoot: string, now: number): boolean {
  const tag = channel.toUpperCase();
  const root = normalize(gameRoot);
  let startedAt: number | null = null;
  for (const line of log.split(/\r?\n/)) {
    const start = /\[Pipeline\] Installing Star Citizen (\S+) \S+ at (.+?) \(type:/.exec(line);
    if (start) {
      if (start[1]!.toUpperCase() !== tag || normalize(start[2]!) !== root) continue;
      const at = /"t":"(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)/.exec(line);
      startedAt = at ? new Date(`${at[1]}T${at[2]}`).getTime() : now;
      continue;
    }
    // The path as well as the channel: two libraries can hold a LIVE each.
    const end = /(?:Delta update completed \(SC (\S+) \S+\) in |Compiling shaders for SC ([^\s:]+): )(.+)/.exec(line);
    if (end && (end[1] ?? end[2])!.toUpperCase() === tag && normalize(end[3]!).startsWith(`${root}/`)) startedAt = null;
  }
  return startedAt !== null && now - startedAt < MAX_UPDATE_MS;
}
