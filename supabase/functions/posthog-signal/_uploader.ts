// Warnings of the Data Uploader -> board items, one per cause (pure, tested in _uploader.test.ts).
//
// A finished uploader job that warned sends one `desktop:job_diagnostics_report`; its lines are in the R2 log the event
// points to. They are no `$exception`, so neither PostHog's alert nor the "new error groups" query ever sees them, yet
// they are about content: a model that was not built, a record that could not be read. Here the lines become causes:
//
//   - the same wording = one cause, however many parts it hit; the item names the parts;
//   - a timeout is the PC's fault and the next run tries again, so it only counts while no later run got through;
//   - `packages not built: …` (skin_export_app) is not a cause of its own: it says which packages the causes cost.

import { redactText } from '../_shared/posthog.ts';

/** How far back a daily run looks: two failed cron days lose nothing. fileFinding(`once`) keeps repeats silent. */
export const UPLOADER_WINDOW_DAYS = 3;
/** Causes filed per run, the most telling first; the board's own daily cap comes on top. */
export const UPLOADER_CAUSES_PER_RUN = 5;
const MAX_NAMES = 30;
/** The uploader cuts a log line here (job-diagnostics.ts MAX_LINE_CHARS): the last name may be half a name. */
const LINE_CUT = 400;
/** A job's report and its step event leave the PC together. */
const SAME_JOB_MS = 60_000;

/** Report `kind` -> the step event's `phase` and what the step makes. */
const STEPS: Readonly<Record<string, { phase: string; label: string }>> = {
  extract: { phase: 'extract', label: 'Spieldaten' },
  skin: { phase: 'skin_build', label: '3D-Modelle' },
  silhouette: { phase: 'silhouette_build', label: 'Silhouetten' },
};
export const UPLOADER_PHASES = Object.values(STEPS).map((s) => s.phase);
export const phaseOf = (kind: string): string | undefined => STEPS[kind]?.phase;

export interface LogLine { level: 'error' | 'warn'; message: string; count: number }
export interface JobReport {
  at: string;
  install: string;
  version: string;
  kind: string;
  lines: LogLine[];
  /** The log does not hold every line. */
  partial: boolean;
}
export interface StepRun { at: string; install: string; phase: string; outcome: string; channel: string; patch: string }

export interface UploaderCause {
  ref: string;
  kind: string;
  cause: string;
  level: 'error' | 'warn';
  count: number;
  affected: string[];
  packages: string[];
  partial: boolean;
  example: string;
  at: string;
  version: string;
  build: string;
}

// ---------------------------------------------------------------- the log

/** The stored transcript (`+05:12 [warn] …`, job-diagnostics.ts formatTranscript). */
export function parseTranscript(text: string): { lines: LogLine[]; partial: boolean } {
  const lines: LogLine[] = [];
  let partial = false;
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\+\d+:\d\d \[(warn|err)\] ?(.*)$/.exec(raw);
    if (m) lines.push({ level: m[1] === 'err' ? 'error' : 'warn', message: m[2].trim(), count: 1 });
    else if (/^… \d+ (?:more )?line\(s\) /.test(raw) || raw === '[truncated]') partial = true;
    // A message with a line break goes on without a prefix.
    else if (raw.trim() && lines.length) lines[lines.length - 1].message += ` ${raw.trim()}`;
  }
  return { lines, partial };
}

const TIMEOUT = 'TimeoutExpired';
/** A tool call in the text says nothing about the cause, and its cut-off tail differs per line. */
const withoutCommand = (message: string) => message.replace(/\b\w*Timeout\w*: .*$/, TIMEOUT).replace(/: Command '.*$/, '');

const GAME_PATH = /\b(?:Data|Objects|UI|Libs)[\\/][^\s"'|:,]+/gi;
const NAME = /\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g;

/** The wording with names, numbers and paths taken out: the same for every part it hit. Same tokens as the uploader's `templateOf`. */
export function causeOf(message: string): string {
  return withoutCommand(message)
    .replace(/[A-Za-z]:[\\/][^\s"'|]*/g, '<path>')
    .replace(GAME_PATH, '<path>')
    .replace(NAME, '<name>')
    .replace(/\d+(?:[.,]\d+)*/g, '#')
    .replace(/<name>(?: \([^)]*\)?)?(?:, (?:<name>(?: \([^)]*\)?)?|…|\w*$))+/g, '<name>, …')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

/** What the line is about: the files it names, else the class names. */
export function affectedOf(message: string): string[] {
  const text = withoutCommand(message);
  const files = (text.match(GAME_PATH) ?? []).map((p) => p.split(/[\\/]/).pop()!.replace(/\.\w+$/, ''));
  if (files.length) return files;
  const names = text.replace(/[A-Za-z]:[\\/][^\s"'|]*/g, '').match(NAME) ?? [];
  return message.length >= LINE_CUT && names.length > 1 ? names.slice(0, -1) : names;
}

const LOST_PACKAGES = /^packages not built: (.+)$/;

// ---------------------------------------------------------------- causes

const ms = (iso: string) => Date.parse(iso);

/** The step event of the same job: it knows the game build, the report of a 3D build does not. */
function stepOf(r: JobReport, steps: readonly StepRun[]): StepRun | undefined {
  return steps.find((s) => s.install === r.install && s.phase === phaseOf(r.kind) && Math.abs(ms(s.at) - ms(r.at)) <= SAME_JOB_MS);
}

/** A later run of the same step on the same PC and channel got through. */
function gotThroughLater(r: JobReport, own: StepRun | undefined, steps: readonly StepRun[]): boolean {
  return steps.some((s) => s.install === r.install && s.phase === phaseOf(r.kind) && s.outcome === 'ok'
    && (!own || s.channel === own.channel) && ms(s.at) - ms(r.at) > SAME_JOB_MS);
}

const unique = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];

/** One entry per step and wording, taken from the newest run that had it: errors first, then by how much they hit. */
export function causesOf(reports: readonly JobReport[], steps: readonly StepRun[]): UploaderCause[] {
  const out = new Map<string, UploaderCause>();
  for (const r of [...reports].sort((a, b) => ms(b.at) - ms(a.at))) {
    const own = stepOf(r, steps);
    const packages = unique(r.lines.flatMap((l) => LOST_PACKAGES.exec(l.message)?.[1].split(/,\s*/) ?? []).filter((n) => !n.startsWith('+')));
    const more = r.lines.some((l) => LOST_PACKAGES.test(l.message) && /\+\d+ more/.test(l.message));
    const here = new Map<string, UploaderCause>();
    for (const l of r.lines) {
      if (LOST_PACKAGES.test(l.message)) continue;
      const cause = causeOf(l.message);
      if (!cause) continue;
      if (cause.includes(TIMEOUT) && gotThroughLater(r, own, steps)) continue;
      const ref = `uploader:${r.kind}:${cause.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)}`;
      if (out.has(ref)) continue;
      const known = here.get(ref);
      if (known) {
        known.count += l.count;
        known.affected.push(...affectedOf(l.message));
        known.partial ||= l.message.length >= LINE_CUT;
        if (l.level === 'error') known.level = 'error';
        continue;
      }
      here.set(ref, {
        ref, kind: r.kind, cause, level: l.level, count: l.count, affected: affectedOf(l.message),
        packages: cause.startsWith('part ') ? packages : [],
        partial: r.partial || more || l.message.length >= LINE_CUT,
        example: redactText(withoutCommand(l.message), 300), at: r.at, version: r.version,
        build: [own?.channel, own?.patch].filter(Boolean).join(' '),
      });
    }
    for (const [ref, c] of here) out.set(ref, { ...c, affected: unique(c.affected) });
  }
  const weight = (c: UploaderCause) => c.packages.length + Math.max(c.affected.length, c.count);
  return [...out.values()].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error') || weight(b) - weight(a));
}

// ---------------------------------------------------------------- the item

const named = (names: string[], partial: boolean) => {
  const rest = names.length - MAX_NAMES;
  return `(${partial ? 'mindestens ' : ''}${names.length}): ${names.slice(0, MAX_NAMES).join(', ')}${rest > 0 ? ` … +${rest}` : ''}`;
};

/** Title, text and facts for `buildItemBody`, plus the one line for a repeat or the day's summary. */
export function uploaderItem(c: UploaderCause): { title: string; problem: string; numbers: string[]; line: string } {
  const label = STEPS[c.kind]?.label ?? c.kind;
  const what = c.cause.includes(TIMEOUT) ? 'Zeitlimit überschritten, nicht gebaut' : `„${c.cause}“`;
  const title = `Data Uploader, ${label}: ${what}`;
  const numbers = [
    `${c.level === 'error' ? 'Fehler' : 'Warnung'}, Vorkommen im Lauf: ${c.count}`,
    ...(c.affected.length ? [`Betroffene Inhalte ${named(c.affected, c.partial)}`] : []),
    ...(c.packages.length ? [`Nicht neu gebaute Pakete ${named(c.packages, c.partial)}`] : []),
    `Meldung: ${c.example}`,
    `Lauf: ${c.at.slice(0, 16).replace('T', ' ')} UTC, Uploader ${c.version}${c.build ? `, ${c.build}` : ''}`,
    'Ereignis in PostHog: desktop:job_diagnostics_report',
  ];
  const problem = 'Der Data Uploader ist durchgelaufen, hat dabei aber Inhalte gemeldet, die er nicht sauber verarbeiten konnte. '
    + 'Zu klären: Fehlen sie auf der Seite, sind sie veraltet oder falsch, und woran liegt es?';
  const size = c.affected.length ? `${c.affected.length} betroffen: ${c.affected.slice(0, 5).join(', ')}` : `${c.count}×`;
  return { title, problem, numbers, line: `${title} (${size})` };
}
