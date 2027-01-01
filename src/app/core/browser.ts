/** Which browser this is. Only for what a feature check cannot answer; everything else asks for the feature. */

/** The parts of `navigator` read here. */
export interface BrowserHints {
  readonly userAgent?: string;
  /** Chromium's client hints; Opera names itself "Opera", the gaming edition "Opera GX". */
  readonly userAgentData?: { readonly brands?: readonly { readonly brand: string }[] };
}

/**
 * A coarse browser name + major version from a user agent: `Chrome 131`, `Firefox 133`, `Safari 18`,
 * `Edge 131`, `Unknown`. Order matters: Edge and Opera also say Chrome, Chrome also says Safari.
 */
export function browserOf(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const table: readonly [string, RegExp][] = [
    ['Edge', /\b(?:Edg|EdgA|EdgiOS)\/(\d+)/],
    ['Opera', /\b(?:OPR|OPiOS)\/(\d+)/],
    ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /\b(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /\bVersion\/(\d+)[\s\S]*\bSafari\//],
  ];
  for (const [name, re] of table) {
    const m = re.exec(ua);
    if (m) return `${name} ${m[1]}`;
  }
  return 'Unknown';
}

/** Opera or Opera GX with Opera's own engine build. Opera on iOS is Apple's WebKit and draws like Safari: not meant here. */
export function isOpera(nav: BrowserHints | undefined): boolean {
  if (!nav) return false;
  if (nav.userAgentData?.brands?.some((b) => /^Opera\b/.test(b.brand))) return true;
  return browserOf(nav.userAgent).startsWith('Opera ') && !/\bOPiOS\//.test(nav.userAgent ?? '');
}
