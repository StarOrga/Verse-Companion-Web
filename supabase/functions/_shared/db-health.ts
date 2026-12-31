// What service-health reports about the database and the live game build (audit 2026-12-25).
// Pure: the numbers come from the RPC db_health(), the published files from the asset bucket.
//
// WHY: a nightly SQL job that fails leaves no trace outside cron.job_run_details, and a publish that breaks after
// `finalize` was answered only reached the function log. On 2026-12-21 the database stood at 494 of 500 MB; on
// 2026-11-21 a live build had no game texts at all. Both were found by looking, hours later.
import { buildItemBody } from './posthog-guard.ts';

export interface DbHealth {
  db_bytes: number;
  failed_jobs: { job: string; at: string; message: string | null }[];
  live_builds: { id: string; channel: string; patch: string; finalized_at: string }[];
  /** Builds whose upload is running or was left behind; absent before migration 20261229150000. */
  open_uploads?: { id: string; channel: string; patch: string; started_at: string }[];
}

export interface HealthFinding {
  ref: string;
  body: string;
  line: string;
}

const MB = 1024 * 1024;
/**
 * The free plan's database quota. Reaching it does NOT stop writes: it is billed as the daily average over the
 * billing period, summed over all projects of the organization, and above it Supabase may refuse every request
 * (402). Read-only mode is a different limit: 95 % of the disk (DB_DISK_GB).
 */
export const DB_LIMIT_MB = 500;
export const DB_WARN_MB = 400;
export const DB_DISK_GB = 2;

/** A build publishes for a few minutes; younger ones are still at it, older ones were reported in their time. */
export const PUBLISH_GRACE_MS = 2 * 3600_000;
export const PUBLISH_WATCH_MS = 4 * 24 * 3600_000;

export function databaseFindings(h: DbHealth): HealthFinding[] {
  const out: HealthFinding[] = [];
  const mb = Math.round(h.db_bytes / MB);
  if (mb >= DB_WARN_MB) {
    const uploads = (h.open_uploads ?? []).map((u) => `${u.patch} ${u.channel} (seit ${u.started_at})`);
    const cause = uploads.length
      ? ' Wahrscheinliche Ursache: ein noch nicht abgeschlossener Daten-Upload belegt zusätzlich Platz, bis er fertig ist.'
      : '';
    out.push({
      ref: 'db-size',
      line: `Datenbank bei ${mb} von ${DB_LIMIT_MB} MB${uploads.length ? `, Upload nicht abgeschlossen: ${uploads.join(', ')}` : ''}`,
      body: buildItemBody({
        title: `Datenbank ist zu ${Math.round((mb / DB_LIMIT_MB) * 100)} % voll`,
        problem: `Speichern geht auch über ${DB_LIMIT_MB} MB weiter. Es zählt der Tagesdurchschnitt im Abrechnungszeitraum über alle Projekte der Organisation; liegt er darüber, kann Supabase alle Anfragen ablehnen (Fehler 402). Nur lesbar wird die Datenbank erst bei 95 % der ${DB_DISK_GB} GB Festplatte.${cause}`,
        numbers: [`Größe: ${mb} MB von ${DB_LIMIT_MB} MB`, `Warnschwelle: ${DB_WARN_MB} MB`, ...(uploads.length ? [`Nicht abgeschlossene Uploads: ${uploads.join(', ')}`] : []), 'Aufräumen: .claude/deep-knowledge/storage.md'],
      }),
    });
  }
  for (const j of h.failed_jobs) {
    out.push({
      ref: `db-job:${j.job}`,
      line: `Nachtlauf ${j.job} fehlgeschlagen: ${j.message ?? 'ohne Meldung'}`,
      body: buildItemBody({
        title: `Nachtlauf ${j.job} ist fehlgeschlagen`,
        problem: 'Der letzte Lauf dieser geplanten Datenbank-Aufgabe endete mit einem Fehler und wurde seither nicht nachgeholt.',
        numbers: [`Zeitpunkt: ${j.at}`, `Meldung: ${j.message ?? 'keine'}`],
      }),
    });
  }
  return out;
}

export function buildsToCheck(h: DbHealth, now: Date): DbHealth['live_builds'] {
  return h.live_builds.filter((b) => {
    const age = now.getTime() - Date.parse(b.finalized_at);
    return age >= PUBLISH_GRACE_MS && age <= PUBLISH_WATCH_MS;
  });
}

/** The index files every published build must have, relative to the asset host. */
const LISTS = 'Katalog-Listen';
export const publishedFiles = (buildId: string) => [
  { what: 'englische Spieltexte', path: `codex-locale/${buildId}/en/index.json` },
  { what: LISTS, path: `codex-lists/${buildId}/index.json` },
];

export interface PublishCheckDeps {
  /** true only when the bucket says the file is not there. */
  missing(path: string): Promise<boolean>;
  /** Claims the one automatic lists publish of a build, for good: true exactly once per build. */
  claimRetry(buildId: string): Promise<boolean>;
  /** Starts the lists publish; true = accepted. */
  startLists(buildId: string): Promise<boolean>;
}

/**
 * One live build: null when its files are there, or when only the lists are missing and their publish was just
 * started again. That happens once per build (#551); lists still missing at the next check are reported, and so
 * is a publish that could not be started. Missing texts are reported at once, they have no such retry.
 */
export async function checkPublished(build: DbHealth['live_builds'][number], deps: PublishCheckDeps): Promise<HealthFinding | null> {
  const gone: string[] = [];
  for (const f of publishedFiles(build.id)) if (await deps.missing(f.path)) gone.push(f.what);
  if (!gone.length) return null;
  if (!gone.includes(LISTS)) return publishFinding(build, gone);
  if (!(await deps.claimRetry(build.id))) return publishFinding(build, gone, 'Listen wurden bereits einmal automatisch neu angestoßen');
  if (!(await deps.startLists(build.id))) return publishFinding(build, gone, 'Neue Veröffentlichung der Listen ließ sich nicht starten');
  return gone.length > 1 ? publishFinding(build, gone, 'Veröffentlichung der Listen wurde gerade neu angestoßen') : null;
}

export function publishFinding(build: DbHealth['live_builds'][number], missing: string[], retry?: string): HealthFinding {
  return {
    ref: `codex-publish:${build.id}`,
    line: `${build.patch} ${build.channel}: ${missing.join(' und ')} fehlen im Speicher`,
    body: buildItemBody({
      title: `Patch ${build.patch} ${build.channel} ist unvollständig veröffentlicht`,
      problem: 'Der Patch ist live, aber ein Teil der Dateien, die nach dem Hochladen entstehen, fehlt. Betroffene Seiten zeigen Rückfalltexte oder laden langsamer.',
      numbers: [`Es fehlen: ${missing.join(', ')}`, `Build: ${build.id}`, `Live seit: ${build.finalized_at}`, ...(retry ? [`Automatischer Versuch: ${retry}`] : [])],
    }),
  };
}
