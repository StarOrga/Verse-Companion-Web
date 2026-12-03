/** "vor 2 Tagen" in the reader's language, from the largest unit that fits. */
export function agoText(iso: string, lang: string | undefined, now: number = Date.now()): string {
  const fmt = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  const min = Math.round((Date.parse(iso) - now) / 60_000);
  if (Math.abs(min) < 60) return fmt.format(min, 'minute');
  const h = Math.round(min / 60);
  return Math.abs(h) < 24 ? fmt.format(h, 'hour') : fmt.format(Math.round(h / 24), 'day');
}

/** Clock time of an instant ("21:56", "09:56 PM") in the reader's language. */
export function clockText(iso: string, lang: string | undefined): string {
  return new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/** A duration as hours and minutes; the unit words come from the caller (i18n). */
export function durationParts(ms: number): { h: number; m: number } {
  const min = Math.max(0, Math.round(ms / 60_000));
  return { h: Math.floor(min / 60), m: min % 60 };
}

/** A signed number: `+1,200`, `−300`, `0` (a real minus sign, as the Statistik tiles write it). */
export function signedText(n: number, lang: string | undefined): string {
  const abs = new Intl.NumberFormat(lang).format(Math.abs(n));
  return (n > 0 ? '+' : n < 0 ? '−' : '') + abs;
}
