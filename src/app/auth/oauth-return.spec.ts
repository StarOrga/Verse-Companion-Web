import { restoreRedirectQuery, stashRedirectQuery, withRedirectQuery } from './oauth-return';

const KEY = 'sc.oauth-redirect-qs';
const ORIGIN = 'https://app.test';

describe('query of the target page across an OAuth sign-in', () => {
  beforeEach(() => sessionStorage.removeItem(KEY));
  afterEach(() => sessionStorage.removeItem(KEY));

  /** The page load after the provider sent the browser back to `href`; answers the address bar. */
  function comeBack(href: string): string {
    const win = {
      location: new URL(href),
      history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => (win.location = new URL(url)) },
      sessionStorage,
    };
    restoreRedirectQuery(win as unknown as Window);
    return win.location.href;
  }

  it('hands the provider a bare path and brings the query back beside the auth code', () => {
    expect(stashRedirectQuery('/codex/index?kind=ship&q=a%20b#list')).toBe('/codex/index');
    const url = new URL(comeBack(`${ORIGIN}/codex/index?code=abc`));
    expect(url.origin + url.pathname).toBe(`${ORIGIN}/codex/index`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ code: 'abc', kind: 'ship', q: 'a b' });
    expect(url.hash).toBe('#list');
  });

  it('does it once', () => {
    stashRedirectQuery('/codex?kind=ship');
    comeBack(`${ORIGIN}/codex?code=abc`);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(comeBack(`${ORIGIN}/codex?code=def`)).toBe(`${ORIGIN}/codex?code=def`);
  });

  it('leaves another page and an ordinary visit alone', () => {
    stashRedirectQuery('/codex?kind=ship');
    expect(comeBack(`${ORIGIN}/codex`)).toBe(`${ORIGIN}/codex`);
    expect(comeBack(`${ORIGIN}/hq?code=abc`)).toBe(`${ORIGIN}/hq?code=abc`);
  });

  it('leaves the entry to the desktop connect pages', () => {
    stashRedirectQuery('/apps/starscape/connect?cb=http%3A%2F%2F127.0.0.1%3A5000&state=s');
    const back = `${ORIGIN}/apps/starscape/connect?code=abc`;
    expect(comeBack(back)).toBe(back);
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
  });

  it('forgets an abandoned sign-in when the next target has no query', () => {
    stashRedirectQuery('/codex?kind=ship');
    expect(stashRedirectQuery('/codex')).toBe('/codex');
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('never leaves the origin and never lets a link bring its own auth parameters', () => {
    const here = `${ORIGIN}/codex?code=real`;
    expect(withRedirectQuery(here, { path: '//evil.example/codex', qs: 'a=1' })).toBeNull();
    expect(withRedirectQuery(here, { path: 'https://evil.example/codex', qs: 'a=1' })).toBeNull();
    expect(withRedirectQuery(here, { path: '/other', qs: 'a=1' })).toBeNull();
    expect(withRedirectQuery(here, null)).toBeNull();
    const url = new URL(withRedirectQuery(here, { path: '/codex', qs: 'code=fake&access_token=t&error=x&ok=1' })!);
    expect(Object.fromEntries(url.searchParams)).toEqual({ code: 'real', ok: '1' });
  });

  it('drops a fragment that carries auth parameters', () => {
    const here = `${ORIGIN}/codex?code=real`;
    for (const hash of ['access_token=t&refresh_token=r', 'x=1&error_description=y', '?code=fake', 'access%5Ftoken=t']) {
      expect(withRedirectQuery(here, { path: '/codex', qs: `ok=1#${hash}` }), hash).toBe(`${here}&ok=1`);
    }
  });

  it('survives a broken entry', () => {
    sessionStorage.setItem(KEY, '{nope');
    expect(comeBack(`${ORIGIN}/codex?code=abc`)).toBe(`${ORIGIN}/codex?code=abc`);
  });
});
