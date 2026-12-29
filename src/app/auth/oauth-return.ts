/**
 * Brings the query (and fragment) of the target page back after a Google or Discord sign-in.
 *
 * The provider returns to a bare path: Supabase compares the whole redirect URL with its allowlist, which has no
 * entry with a query. The login page therefore keeps the rest here, and `main.ts` puts it back into the address bar
 * before the router and Supabase read it, so the target page opens the way it was linked, in one navigation.
 *
 * Never an open redirect: only parameters and a fragment are added to the URL that is already open, and only when
 * its path is the one the sign-in was started for.
 */
const KEY = 'sc.oauth-redirect-qs';

/** The two connect pages take their callback out of the entry themselves (DesktopAuth/DesktopReadAuthComponent). */
const READ_BY_THE_PAGE = new Set(['/apps/uploader/auth', '/uploader/auth', '/apps/starscape/connect', '/desktop/connect']);

/** What Supabase reads from a return URL: a link must not be able to bring its own. */
const AUTH_PARAMS = new Set(['code', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token']);

/** Splits `target` for the provider: returns the bare path, keeps the rest for the way back. */
export function stashRedirectQuery(target: string): string {
  const qIdx = target.indexOf('?');
  try {
    // One entry per sign-in: an abandoned earlier one must not decorate this return.
    if (qIdx === -1) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify({ path: target.slice(0, qIdx), qs: target.slice(qIdx + 1) }));
  } catch {
    /* private mode / disabled storage: the target opens without its query */
  }
  return qIdx === -1 ? target : target.slice(0, qIdx);
}

/** The URL to show instead of `href`, or null when the entry does not belong to this page. */
export function withRedirectQuery(href: string, stash: unknown): string | null {
  const { path, qs } = (stash ?? {}) as { path?: unknown; qs?: unknown };
  if (typeof path !== 'string' || typeof qs !== 'string' || !path.startsWith('/')) return null;
  const url = new URL(href);
  let wanted: URL;
  try {
    wanted = new URL(`${path}?${qs}`, url.origin);
  } catch {
    return null;
  }
  if (wanted.origin !== url.origin || wanted.pathname !== url.pathname) return null;
  const present = new Set(url.searchParams.keys());
  for (const [name, value] of wanted.searchParams) {
    if (!AUTH_PARAMS.has(name) && !present.has(name)) url.searchParams.append(name, value);
  }
  // Supabase reads a session from the fragment as well.
  const fragmentKeys = [...new URLSearchParams(wanted.hash.slice(1)).keys()];
  if (!url.hash && !fragmentKeys.some((name) => AUTH_PARAMS.has(name))) url.hash = wanted.hash;
  return url.href;
}

/** Called once from `main.ts`, before bootstrap. Acts only on a return from the provider, and only once. */
export function restoreRedirectQuery(win: Pick<Window, 'location' | 'history' | 'sessionStorage'> = window): void {
  try {
    const returned = new URLSearchParams(win.location.search);
    if (!returned.has('code') && !returned.has('error')) return;
    if (READ_BY_THE_PAGE.has(win.location.pathname)) return;
    const raw = win.sessionStorage.getItem(KEY);
    if (!raw) return;
    win.sessionStorage.removeItem(KEY);
    const next = withRedirectQuery(win.location.href, JSON.parse(raw));
    if (next) win.history.replaceState(win.history.state, '', next);
  } catch {
    /* a broken or blocked entry: the page opens without its query */
  }
}
