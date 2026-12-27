/**
 * The answers behind the faked pass of the mobile gate (docs/mobile-gate.md): five pages behind the login whose layout
 * depends on data, with names as long as real ones get. Nothing here is a credential: the token is unsigned text that
 * only the page itself reads, and no request leaves the machine.
 */
const ME = '00000000-0000-4000-8000-000000000001';
const FRIEND = '00000000-0000-4000-8000-000000000002';
const T = '2026-11-02T18:30:00Z';
const LONG = 'Commander_Nightingale_';

const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'gate@example.com', created_at: T, app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [{ provider: 'email', id: ME, user_id: ME }] };

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** Runs before every page load: a session of the made-up user, decided consent, the extension's half of the hand-over. */
function sessionScript() {
  const exp = Math.floor(Date.now() / 1000) + 86_400;
  const session = { access_token: `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: ME, role: 'authenticated', exp })}.none`, refresh_token: 'none', token_type: 'bearer', expires_in: 86_400, expires_at: exp, user };
  const payload = { version: 1, source: 'rsi', capturedAt: Date.parse(T), fingerprint: 'gate', ships: IMPORT };
  return `(() => {
    try {
      localStorage.setItem('sc.auth', ${JSON.stringify(JSON.stringify(session))});
      localStorage.setItem('sc.consent', '{"preferences":true,"statistics":false,"decidedAt":"${T}"}');
      localStorage.setItem('sc.lang', 'de');
    } catch { /* about:blank has no storage */ }
    // A socket is not a request the gate can answer: this one never opens, so the live project is never dialled.
    window.WebSocket = class extends EventTarget { constructor(url) { super(); this.url = url; this.readyState = 0; } send() {} close() { this.readyState = 3; } };
    addEventListener('message', (e) => {
      if (e.data?.type === 'hangar-import:request') postMessage({ source: 'sc-companion-extension', type: 'hangar-import:payload', payload: ${JSON.stringify(payload)} }, location.origin);
    });
  })()`;
}

const IMPORT = [
  { name: 'Constellation Andromeda', ship_name: null, ship_code: 'RSI_Constellation_Andromeda', entity_type: 'ship' },
  { name: 'Mercury Star Runner', ship_name: null, ship_code: 'CRUS_Star_Runner', entity_type: 'ship' },
  { name: 'A ship name that no catalogue knows and that needs two lines', ship_name: null, ship_code: null, entity_type: 'ship' },
];

const metric = (key, me, friend, me_points, friend_points) => ({ key, better: /rate$/.test(key) && key !== 'success_rate' ? 'fewer' : 'more', me, friend, friend_hidden: false, status: 'scored', me_points, friend_points });
const category = (key, me, friend, ...metrics) => ({ key, me, friend, scored: 2, metrics });
const DUEL = {
  status: 'ok', window_days: 30, me_shares_play: true, friend_shares_play: true, me_live: true, me_recent: false, scored: 10, me: 11, friend: 9,
  categories: [
    category('contracts', 2, 2, metric('contracts_completed', 1042, 931, 2, 0), metric('success_rate', 88, 94, 0, 2)),
    category('trade', 1, 3, metric('sales', 1_240_000_000, 1_215_000_000, 1, 1), metric('refinery', 6, 9, 0, 2)),
    category('survival', 3, 1, metric('downed_rate', 0.5, 0.8, 2, 0), metric('ships_lost_rate', 0.3, 0.3, 1, 1)),
    category('exploration', 3, 1, metric('destinations', 17, 12, 2, 0), metric('kartograph_rank', 3, 3, 1, 1)),
    category('crew', 2, 2, metric('einsaetze_done', 4, 2, 2, 0), metric('blueprints', 0, 5, 0, 2)),
  ],
};
const STATS = { ships: 23, sets: 12, einsaetze_planned: 4, einsaetze_done: 18, missions_30d: 142, kartograph_rank: 3, active_days_30: 27, desktop_connected: true };
const friend = { user_id: FRIEND, display_name: null, username: `${LONG}of_Microtech` };

const RPC = {
  my_account_status: [{ suspended: false, suspended_at: null, suspended_until: null, suspension_reason: null, warning_id: null, warning_reason: null, warning_at: null }],
  is_admin: true,
  list_my_friend_edges: [{ kind: 'friend', request_id: null, since: T, ...friend }],
  list_friend_compare: { me: STATS, friends: [{ ...friend, stats: STATS }] },
  friend_duel: DUEL,
  get_my_social_visibility: { general: { hangar: true, flagship: true, presence: true, stats: true, play: true }, overrides: [] },
  pending_access_requests: [
    { id: 'r1', email: 'a.rather.long.name.with.dots@subdomain.example-organisation.com', handle: `${LONG}Two`, message: 'Hi, I fly with the org since 3.18 and would like to plan our mining runs here. Is there still room?', created_at: T, allowlisted: true, joined: false },
    { id: 'r2', email: 'short@example.com', handle: null, message: null, created_at: T, allowlisted: false, joined: false },
  ],
  list_users_for_admin: [{ id: ME, email: user.email, display_name: null, username: 'gate', role: 'admin', created_at: T, last_sign_in_at: T, last_seen_at: T, report_count: 0 }],
};

const SHIPS = [
  ['RSI_Constellation_Andromeda', 'Constellation Andromeda', 'RSI', 5],
  ['CRUS_Star_Runner', 'Mercury Star Runner', 'CRUS', 4],
].map(([class_name, name_localized, manufacturer_code, size]) => ({ class_name, name_localized, manufacturer_code, size, build_id: 'b1', role: 'Gunship', crew_size: 4, is_variant: false,
  payload: { mass: 1_000_000 * size, cargo: 24 * size, crewSize: size, flight: { scmSpeed: 200 - size, maxSpeed: 1100 - size, boostSpeed: 400 }, dimensions: { x: 26, y: 61, z: 14 } } }));

const TABLES = {
  codex_builds: [{ id: 'b1', channel: 'LIVE', patch_version: '4.3', build_number: 1, schema_version: 1, quality_score: 1, tool_version: '1', entity_counts: { ship: 2 }, is_current: true, extracted_at: T }],
  codex_ships: SHIPS,
  profiles: [{ id: ME, role: 'admin', is_approved: true, username: 'gate', rsi_handle: `${LONG}RSI`, preferred_lang: 'de', preferred_region: 'DE', ui_prefs: {} }],
};

const FUNCTIONS = { 'rsi-upcoming-ships': { ships: [] } };

const LISTS = /^(list_|pending_)/;

/** One answer of the made-up project: what is not listed above is empty, as for a new account. */
export function answerRequest(method, url) {
  const [, area, , ...rest] = url.pathname.split('/');
  if (area === 'auth') return { status: 200, body: user };
  if (area === 'functions') return { status: 200, body: FUNCTIONS[rest[0]] ?? {} };
  if (area !== 'rest') return { status: 200, body: {} };
  if (rest[0] === 'rpc') return { status: 200, body: RPC[rest[1]] ?? (LISTS.test(rest[1]) ? [] : null) };
  const rows = method === 'GET' ? (TABLES[rest[0]] ?? []) : [];
  const one = url.searchParams.get('class_name')?.match(/^eq\.(.+)$/)?.[1];
  return { status: 200, body: one ? rows.filter((r) => r.class_name === one) : rows };
}

/** `steps` prove that the thing under test is on the page, and open what a tap opens. */
export const FAKED_PAGES = [
  { route: '/social', label: '/social [duel]', steps: [{ see: 'sc-social-duel' }] },
  { route: '/settings', label: '/settings [RSI handle]', steps: [{ see: 'sc-rsi-handle input:enabled' }] },
  { route: '/hq/hangar/import', label: '/hq/hangar/import [review]', steps: [{ see: 'sc-hangar-import .rows .row' }] },
  { route: '/codex#more', label: '/codex [compare tray]', steps: [{ click: '.row:nth-of-type(1) .pin' }, { see: '.tray' }, { click: '.row:nth-of-type(2) .pin' }, { click: '.tray .toggle' }, { see: '.cmp tbody tr' }] },
  { route: '/admin', label: '/admin [access requests]', steps: [{ see: '#requests .req' }] },
];

/**
 * The faked pass: pages behind the login that need data to show the thing under test. Every request that leaves the
 * page's own origin is answered here, so the pass needs no account and never reaches the live project.
 */
export async function installFakes(cdp, sessionId, { baseUrl, supabaseUrl }) {
  const own = new URL(baseUrl).origin;
  cdp.on(sessionId, 'Fetch.requestPaused', (p) => {
    const url = new URL(p.request.url);
    if (url.origin === own || url.protocol === 'blob:' || url.protocol === 'data:') {
      cdp.send('Fetch.continueRequest', { requestId: p.requestId }, sessionId).catch(() => {});
      return;
    }
    const answer = url.origin === new URL(supabaseUrl).origin ? answerRequest(p.request.method, url, p.request.postData) : url.pathname.startsWith('/codex-') ? { status: 404, body: {} } : { status: 200, body: {} }; // no published lists: the pages read the tables
    if (process.env.MOBILE_GATE_TRACE) console.log(`  fake  ${p.request.method} ${url.pathname}${url.search}`.slice(0, 260));
    const picture = p.resourceType === 'Image';
    cdp.send('Fetch.fulfillRequest', {
      requestId: p.requestId,
      responseCode: p.request.method === 'OPTIONS' ? 204 : answer.status,
      responseHeaders: [
        { name: 'content-type', value: picture ? 'image/gif' : 'application/json' },
        { name: 'access-control-allow-origin', value: '*' },
        { name: 'access-control-allow-headers', value: p.request.headers['Access-Control-Request-Headers'] || '*' },
        { name: 'access-control-allow-methods', value: '*' },
        { name: 'content-range', value: '0-0/1' },
        { name: 'access-control-expose-headers', value: '*' },
      ],
      body: picture ? 'R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' : Buffer.from(JSON.stringify(answer.body)).toString('base64'),
    }, sessionId).catch(() => {});
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: sessionScript() }, sessionId);
}

