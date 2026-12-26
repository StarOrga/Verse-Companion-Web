/**
 * Every HQ page of the beta shell as a screenshot plus its load figures, against scripts/perf/hq-fixtures.cjs.
 *
 *   npm start                                      # or any served build
 *   node scripts/perf/hq-shots.cjs --out=/tmp/hq [--mode=live|off|empty] [--pages=start,storage] [--views=desktop,phone] [--view=chart|classic] [--full] [--de] [--seq]
 *
 * Needs `playwright` (preinstalled in claude.ai cloud sessions). Prints per page: LCP, long tasks, DOM size,
 * horizontal overflow, page errors and the requests no fixture answers.
 */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const base = require('./fixtures.cjs');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3) || d;
const has = (k) => args.includes(`--${k}`);
const out = opt('out', '/tmp/hq'), origin = opt('base', 'http://127.0.0.1:4200');
const fx = require('./hq-fixtures.cjs')(opt('mode', 'live'));
const PAGES = { start: '/hq', storage: '/hq/storage', hangar: '/hq/storage?bestand=hangar', sammlung: '/hq/storage?bestand=sammlung', alles: '/hq/storage?bestand=alles', focus: '/hq/storage?focus=fs-9', find: '/hq/storage?q=gold', now: '/hq/now', plan: '/hq/plan', stats: '/hq/stats', spots: '/hq/spots', mining: '/hq/mining' };
const VIEWS = { desktop: { viewport: { width: 1440, height: 900 } }, wide: { viewport: { width: 2560, height: 1440 } }, laptop: { viewport: { width: 1180, height: 760 } }, tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true }, phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const t = Math.floor(Date.now() / 1000);
const user = { id: fx.uid, aud: 'authenticated', role: 'authenticated', email: 't@example.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: fx.uid, role: 'authenticated', exp: t + 86400, aud: 'authenticated' })}.sig`, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: t + 86400, user };
const OPS = { eq: (a, b) => String(a) === b, neq: (a, b) => String(a) !== b, gte: (a, b) => String(a) >= b, gt: (a, b) => String(a) > b, lt: (a, b) => String(a) < b, lte: (a, b) => String(a) <= b, is: (a, b) => (b === 'null' ? a == null : String(a) === b), in: (a, b) => b.slice(1, -1).split(',').map((s) => s.replace(/^"|"$/g, '')).includes(String(a)) };

/** The PostgREST subset the HQ reads with: column filters, order, limit and offset. */
function select(rows, q) {
  let r = rows;
  for (const [k, v] of q) {
    const m = /^(not\.)?(eq|neq|gte|gt|lte|lt|is|in)\.(.*)$/s.exec(v);
    if (m && rows.length && k in rows[0]) r = r.filter((x) => OPS[m[2]](x[k], m[3]) !== !!m[1]);
  }
  const [col, dir] = (q.get('order') || '').split(',')[0].split('.');
  if (col) r = [...r].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
  const off = +(q.get('offset') || 0);
  return r.slice(off, q.get('limit') ? off + +q.get('limit') : undefined);
}

const fonts = {};
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const img = fs.readFileSync(path.resolve(__dirname, '../../public/icons/brand/vc-og-1200x630.png'));
  const shoot = async (view) => {
    const ctx = await b.newContext({ ...VIEWS[view], serviceWorkers: 'block', locale: has('de') ? 'de-DE' : 'en-US', reducedMotion: has('reduced') ? 'reduce' : 'no-preference' });
    await ctx.addInitScript(([s, consent, hqView]) => {
      localStorage.setItem('sc.hq.view', hqView);
      localStorage.setItem('sc.auth', s); localStorage.setItem('sc.consent', consent);
      localStorage.setItem('sc.beta', JSON.stringify({ verse: true, shell: true, codex: true }));
      window.__lt = []; window.__lcp = 0;
      new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(e.duration))).observe({ type: 'longtask', buffered: true });
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true });
    }, [JSON.stringify(session), JSON.stringify({ v: 1, essential: true, preferences: true, statistics: false, at: new Date().toISOString() }), opt('view', 'chart')]);
    const one = async (name) => {
      const page = await ctx.newPage();
      const errors = [], unknown = new Set();
      page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
      page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text()) && errors.push(m.text().slice(0, 200)));
      // The web fonts are the page's real look: they come from the network, everything else from the fixtures.
      await page.route((u) => u.hostname.endsWith('fonts.gstatic.com') || u.hostname === 'fonts.googleapis.com', async (rt) => {
        // One download per font file and run: a page never falls back to a system font because of a slow request.
        const key = rt.request().url();
        fonts[key] ??= rt.fetch().then(async (r) => ({ status: r.status(), headers: r.headers(), body: await r.body() }));
        await fonts[key].then((f) => rt.fulfill(f), () => rt.abort());
      });
      await page.route((u) => !['127.0.0.1', 'localhost', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(u.hostname), (rt) => {
        const r = rt.request(), u = new URL(r.url());
        const json = (o) => rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o ?? null) });
        const single = (r.headers()['accept'] || '').includes('vnd.pgrst.object');
        if (/_blueprints\/[0-9a-f]{64}\.svg$/.test(u.pathname)) return rt.fulfill({ status: 200, contentType: 'image/svg+xml', body: fx.blueprintSvg(u.pathname) });
        if (/\.(jpe?g|png|webp)$/i.test(u.pathname)) return rt.fulfill({ status: 200, contentType: 'image/png', body: img });
        if (u.pathname.endsWith('/auth/v1/user')) return json(user);
        if (u.pathname.includes('fetch-verse-news')) return json(base.feed);
        const rpc = /\/rpc\/(\w+)/.exec(u.pathname)?.[1];
        if (rpc) { let a = {}; try { a = r.postDataJSON() || {}; } catch { /* no body */ } if (fx.rpc[rpc]) return json(fx.rpc[rpc](a)); if (rpc === 'verse_digest') return json(base.digest); unknown.add('rpc ' + rpc); return json([]); }
        const table = /\/rest\/v1\/(\w+)/.exec(u.pathname)?.[1];
        if (table === 'profiles') { const p = { id: fx.uid, role: 'user', is_approved: true, username: 'jerry', display_name: 'Jerry', ui_prefs: {} }; return json(single ? p : [p]); }
        if (table === 'codex_builds') return json(single ? base.build : [base.build]);
        if (table && fx.tables[table]) { const hit = select(fx.tables[table], u.searchParams);
          // A write answers like PostgREST: the changed rows (an empty answer reads as "deleted elsewhere" to the app).
          if (r.method() === 'PATCH') { let c = {}; try { c = r.postDataJSON() || {}; } catch { /* no body */ } hit.forEach((x) => Object.assign(x, c)); }
          const rows = r.method() === 'GET' || r.method() === 'PATCH' ? hit : r.method() === 'POST' ? [].concat(r.postDataJSON() ?? []) : []; return json(single ? rows[0] ?? null : rows); }
        unknown.add(table || u.hostname + u.pathname);
        return rt.fulfill({ status: 200, contentType: 'application/json', body: single ? 'null' : '[]' });
      });
      await page.goto(origin + (PAGES[name] || name), { waitUntil: 'commit' });
      await page.waitForSelector('sc-hq-landing h1.title, sc-hq-page-frame h1, sc-hq-shell h1', { timeout: 45_000 }).catch(() => errors.push('no HQ page after 45 s'));
      await page.waitForTimeout(+opt('wait', 3500));
      const info = await page.evaluate(() => ({ lcp: Math.round(window.__lcp), lt: Math.round(window.__lt.reduce((a, x) => a + x, 0)), dom: document.getElementsByTagName('*').length, over: document.documentElement.scrollWidth - innerWidth, h: document.documentElement.scrollHeight, path: location.pathname, anims: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity).length }));
      await page.screenshot({ path: path.join(out, `${name.replace(/\W+/g, '-')}-${view}.png`), fullPage: has('full') });
      console.log(`${name}/${view}`, JSON.stringify(info), errors.length ? 'ERRORS ' + JSON.stringify([...new Set(errors)].slice(0, 4)) : '', has('verbose') ? [...unknown].join(', ') : '');
      await page.close();
    };
    const names = opt('pages', Object.keys(PAGES).join(',')).split(',');
    // Side by side for looking; one after the other (--seq) when the load figures have to be trusted.
    if (has('seq')) for (const n of names) await one(n);
    else { const queue = [...names]; await Promise.all([1, 2, 3].map(async () => { while (queue.length) await one(queue.shift()); })); }
    await ctx.close();
  };
  const views = opt('views', 'desktop,phone').split(',');
  if (has('seq')) for (const v of views) await shoot(v);
  else await Promise.all(views.map(shoot));
  await b.close();
})();
