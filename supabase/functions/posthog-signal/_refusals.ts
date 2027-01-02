// Write refusals of the R2 cost guard (`server:storage_refusal`, ingest-skins) that pile up -> one board finding.
// One refusal is an Analytics hiccup the next upload run gets past; several spread over a day are not.
// Pure: the query text and the decision, no I/O (_refusals.test.mjs).

import { STORAGE_REFUSAL_EVENT } from '../ingest-skins/_r2-failure.ts';
import { buildItemBody, hogIso } from '../_shared/posthog-guard.ts';

export const REFUSAL_REF = 'trend:storage-refusal';

/**
 * Ten-minute slots of one day with a refusal before it is reported. Slots, not events: an uploader run sends up to
 * four packages at once, so one short outage yields up to four refusals before the run stops.
 */
export const REFUSAL_MIN_SLOTS = 3;

/** One row: slots, refusals, distinct reasons, last one. */
export const REFUSAL_QUERY = `select uniq(toStartOfTenMinutes(timestamp)) s, count() n, groupUniqArray(3)(toString(properties.reason)) r, max(timestamp) z
    from events where event = '${STORAGE_REFUSAL_EVENT}' and timestamp >= now() - interval 1 day`;

/** The finding for the query's rows, or null below the threshold. */
export function refusalFinding(rows: unknown[][], url: string): { ref: string; body: string; line: string; lastSeen?: string } | null {
  const [slots, count, reasons, last] = rows[0] ?? [];
  if (!(Number(slots) >= REFUSAL_MIN_SLOTS)) return null;
  const why = (Array.isArray(reasons) ? reasons : []).filter(Boolean).join(' | ') || 'unbekannt';
  return {
    ref: REFUSAL_REF,
    body: buildItemBody({
      title: 'Uploads werden wiederholt vom R2-Kostenschutz abgelehnt',
      problem: 'Der R2-Verbrauch war in den letzten 24 Stunden mehrmals nicht lesbar. Solange er unbekannt ist, nimmt ingest-skins keine Uploads an.',
      numbers: [`Ablehnungen: ${count}`, `betroffene 10-Minuten-Abschnitte: ${slots}`, `Grund: ${why}`, `Ereignis: ${STORAGE_REFUSAL_EVENT}`],
      link: url,
    }),
    line: `R2-Verbrauch nicht lesbar, ${count} Uploads abgelehnt (${why}) ${url}`,
    lastSeen: hogIso(last),
  };
}
