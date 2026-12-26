/**
 * A full player's HQ as backend rows (no real backend in the loop): stock over several places, a small fleet, FPS
 * sets, two Nachschub packages with Einsaetze, a running game with telemetry and a month of statistics. Used by
 * scripts/perf/hq-shots.cjs to look at and measure every HQ page. `mode`: 'live' (game runs), 'off' (last seen
 * yesterday) or 'empty' (a new account).
 */
const uid = '00000000-0000-4000-8000-000000000001';
const DAY = 86400e3;
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Stand-in hull drawings (the real ones live in R2): one outline per ship, in the data uploader's file format. */
const HULLS = {
  aegs_avenger_titan: [[0, -50], [5, -28], [9, -6], [42, 14], [44, 24], [14, 22], [11, 40], [4, 46]],
  anvl_f7c_hornet_mk2: [[0, -48], [6, -30], [10, -10], [34, 4], [38, 20], [16, 18], [18, 40], [6, 36]],
  rsi_constellation_andromeda: [[0, -56], [8, -48], [9, -20], [16, -8], [44, 26], [46, 40], [18, 34], [12, 48], [4, 50]],
  drak_cutlass_black: [[0, -46], [10, -40], [12, -8], [34, -2], [40, 20], [30, 26], [14, 22], [14, 44], [6, 46]],
  misc_prospector: [[0, -40], [14, -34], [18, -8], [30, 2], [30, 26], [16, 30], [12, 42]],
  argo_mole: [[0, -44], [22, -38], [26, 0], [34, 10], [32, 34], [18, 44]],
  rsi_polaris: [[0, -62], [9, -52], [12, -10], [22, 6], [40, 30], [36, 50], [14, 56]],
};
const blueprintIndex = Object.keys(HULLS).map((k, i) => ({ ship_id: k, blueprint_path: null, blueprint_icon_path: `_blueprints/${String(i).repeat(64)}.svg` }));
function blueprintSvg(p) {
  const half = Object.values(HULLS)[+/_blueprints\/(\d)/.exec(p)[1]];
  const all = [...half, ...half.slice(1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => `${x + 64} ${y + 64}`);
  const lines = half.slice(1, -1).map(([x, y]) => `M${64 + x} ${64 + y}L${64 + x * 0.3} ${64 + y + 8}M${64 - x} ${64 + y}L${64 - x * 0.3} ${64 + y + 8}`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" data-sc-blueprint="1" data-lod="icon" viewBox="0 0 128 128"><g data-view="top" data-projection='{"frame":"gltf-y-up-metres","m":[[1,0,0,64],[0,0,1,64]],"box":[14,0,100,124]}'><path class="bp-hull" d="M${all.join('L')}Z"/><path class="bp-major" d="${lines}M64 ${64 + half[0][1]}L64 ${64 + half[half.length - 1][1]}"/></g></svg>`;
}

module.exports = function hqFixtures(mode = 'live') {
  const now = Date.now();
  const iso = (agoMs) => new Date(now - agoMs).toISOString();
  const day = (d) => iso(d * DAY).slice(0, 10);
  const stamps = (d) => ({ created_at: iso(d * DAY), updated_at: iso(d * DAY), synced_at: iso(d * DAY) });
  if (mode === 'empty') return { uid, tables: {}, rpc: { hq_stats: () => null }, blueprintSvg };

  const places = [
    ['Area18', 'Stanton', 0.4], ['Lorville', 'Stanton', 2], ['Everus Harbor', 'Stanton', 9],
    ['Orison', 'Stanton', 1], ['Ruin Station', 'Pyro', 14], ['Levski', 'Nyx', 5],
  ];
  const stock = [
    ['Area18', 'Quantanium', 'Quantanium', 32.4, 'scu'], ['Area18', 'P4-AR Rifle', 'behr_rifle_ballistic_01', 3, 'pcs'],
    ['Area18', 'MedPen (Hemozal)', 'crlf_consumable_healing_01', 24, 'pcs'], ['Area18', 'Novikov Helmet', 'rsi_explorer_armor_heavy_helmet_01', 1, 'pcs'],
    ['Lorville', 'Gold', 'Gold', 118, 'scu'], ['Lorville', 'Laranite', 'Laranite', 64.25, 'scu'], ['Lorville', 'Hadanite', 'Hadanite', 41, 'pcs'],
    ['Lorville', 'FS-9 LMG', 'behr_lmg_ballistic_01', 2, 'pcs'], ['Everus Harbor', 'CF-337 Panther Repeater', 'KLWE_LaserRepeater_S3', 4, 'pcs'],
    ['Everus Harbor', 'FR-86 Shield Generator', 'SHLD_GODI_S03_FR86_SCItem', 1, 'pcs'], ['Everus Harbor', 'Titanium', 'Titanium', 96, 'scu'],
    ['Orison', 'Arrowhead Sniper Rifle', 'ksar_sniper_energy_01', 1, 'pcs'], ['Orison', 'Agricium', 'Agricium', 22, 'scu'],
    ['Ruin Station', 'RCMBNT-RGL-1', 'rcmbnt_rgl_1', 6, 'pcs'], ['Ruin Station', 'Carinite', 'Carinite', 12, 'pcs'],
    ['Levski', 'Pyro RYT Multi-Tool', 'grin_multitool_01', 2, 'pcs'], ['Levski', 'Tungsten', 'Tungsten', 48, 'scu'],
  ];
  const blueprints = ['P4-AR Rifle', 'FS-9 LMG', 'Arrowhead Sniper Rifle', 'Novikov Helmet', 'CF-337 Panther Repeater'];
  const ships = [
    ['AEGS_Avenger_Titan', 'Brieftaube', 1], ['ANVL_F7C_Hornet_Mk2', null, 2], ['RSI_Constellation_Andromeda', 'Nordlicht', 3],
    ['DRAK_Cutlass_Black', null, null], ['MISC_Prospector', 'Grubenlampe', null], ['ARGO_MOLE', null, null], ['RSI_Polaris', null, null],
  ];
  const tables = {
    hq_inventory_snapshots: [
      ...places.map(([location, system, d]) => ({ user_id: uid, location, system, source: 'ocr', taken_at: iso(d * DAY), item_count: stock.filter((s) => s[0] === location).length, created_at: iso(d * DAY), updated_at: iso(d * DAY) })),
      { user_id: uid, location: 'Blueprints', system: null, source: 'manual', taken_at: iso(DAY), item_count: blueprints.length, created_at: iso(DAY), updated_at: iso(DAY) },
    ],
    hq_inventory_items: [
      ...stock.map(([location, name, class_name, qty, unit], i) => ({ user_id: uid, location, name, class_name, qty, unit, updated_at: iso(i * 3600e3) })),
      ...blueprints.map((name, i) => ({ user_id: uid, location: 'Blueprints', name, class_name: 'BP_CRAFT_' + (stock.find((s) => s[1] === name)?.[2] ?? name), qty: 1, unit: 'pcs', updated_at: iso(i * DAY) })),
    ],
    hq_inventory_stacks: [
      { user_id: uid, location: 'Area18', name: 'Quantanium', quality: 812, qty: 20, updated_at: iso(DAY) },
      { user_id: uid, location: 'Area18', name: 'Quantanium', quality: 540, qty: 12.4, updated_at: iso(DAY) },
      { user_id: uid, location: 'Lorville', name: 'Laranite', quality: 655, qty: 64.25, updated_at: iso(DAY) },
    ],
    hangar_ships: ships.map(([ship_class_name, custom_name, pinned_rank], i) => ({ id: id('a', i + 1), user_id: uid, ship_class_name, custom_name, pinned_rank, status: 'owned', notes: null, selected_skin_id: null, qty: 1, origin: i % 2 ? 'ingame' : 'pledge', created_at: iso((40 - i) * DAY), updated_at: iso(i * DAY) })),
    hangar_ship_configs: ships.slice(0, 4).map(([, name], i) => ({ id: id('b', i + 1), user_id: uid, hangar_ship_id: id('a', i + 1), name: ['Kurier', 'Kopfgeld', 'Crew-Fracht', 'Bunker'][i], role: ['cargo', 'combat', 'cargo', 'multipurpose'][i], loadout: [], is_active: true, is_wish: false, created_at: iso(20 * DAY), updated_at: iso(2 * DAY) })),
    hangar_role_loadouts: [
      ['Bunker schwer', 'fps'], ['Mining-Ausflug', 'mining'], ['Sani', 'medical'],
    ].map(([name, role], i) => ({ id: id('c', i + 1), user_id: uid, name, role, items: [{ slot: 'primary', className: 'behr_rifle_ballistic_01', kind: 'weapon' }], created_at: iso(12 * DAY), updated_at: iso(i * DAY) })),
    hq_supply_packages: [
      { user_id: uid, id: id('d', 1), name: 'Hornet Kopfgeld', status: 'active', slot: 1, snapshot: {}, type: 'normal', event_id: null, goal_auec: null, progress_auec: 0, archived_at: null, deleted_at: null, ...stamps(3) },
      { user_id: uid, id: id('d', 2), name: 'Quantanium verkaufen', status: 'active', slot: 2, snapshot: {}, type: 'verkauf', event_id: null, goal_auec: 2500000, progress_auec: 940000, archived_at: null, deleted_at: null, ...stamps(5) },
      { user_id: uid, id: id('d', 3), name: 'Bunkerabend mit Crew', status: 'active', slot: 3, snapshot: {}, type: 'normal', event_id: null, goal_auec: null, progress_auec: 0, archived_at: null, deleted_at: null, ...stamps(1) },
    ],
    hq_supplies: [
      ['CF-337 Panther Repeater', 4, true, 'weapon', 'KLWE_LaserRepeater_S3', 1], ['FR-86 Shield Generator', 1, true, 'component', 'SHLD_GODI_S03_FR86_SCItem', 1],
      ['Omnisky VI Cannon', 2, false, 'weapon', 'AMRS_LaserCannon_S2', 1], ['Marksman II Missile', 8, false, 'component', 'MISL_S02_CS_FSKI_Tempest', 1], ['QuadraCell MX', 1, false, 'component', 'POWR_AEGS_S02_QuadraCell_SCItem', 1],
      ['MedPen (Hemozal)', 20, true, 'item', 'crlf_consumable_healing_01', 3], ['P4-AR Magazine', 12, false, 'item', 'behr_rifle_ballistic_01_mag', 3], ['Novikov Core', 1, false, 'item', 'rsi_explorer_armor_heavy_core_01', 3],
    ].map(([name, qty, done, entity_kind, class_name, pkg], i) => ({ user_id: uid, id: id('e', i + 1), name, qty, done, entity_kind, class_name, set_kind: null, set_id: null, step_kind: 'buy', wanted: true, source: 'manual', gather: null, min_quality: null, amount: null, unit: null, for_class_name: null, package_id: id('d', pkg), deleted_at: null, ...stamps(2) })),
    hq_einsaetze: [
      { user_id: uid, id: id('f', 1), title: 'Waffen und Schilde holen', activity: 'kopfgeld', status: 'active', planned_at: null, start_location: 'Area18', package_id: id('d', 1), event_id: null, area: null, deleted_at: null, ...stamps(1) },
      { user_id: uid, id: id('f', 2), title: 'Bunker auf Daymar', activity: 'bunker', status: 'planned', planned_at: iso(-DAY), start_location: null, package_id: id('d', 3), event_id: null, area: null, deleted_at: null, ...stamps(1) },
    ],
    hq_einsatz_steps: [
      [1, 0, 'pickup', 'CF-337 Panther Repeater', 'Everus Harbor', 'Stanton', 4, 'done'], [1, 1, 'buy', 'Omnisky VI Cannon', 'Area18', 'Stanton', 2, 'todo'],
      [1, 2, 'buy', 'Marksman II Missile', 'New Babbage', 'Stanton', 8, 'todo'], [1, 3, 'buy', 'QuadraCell MX', 'Port Tressler', 'Stanton', 1, 'todo'], [1, 4, 'mission', 'HRT: Vyk Senara', 'Crusader', 'Stanton', null, 'todo'],
      [2, 0, 'buy', 'P4-AR Magazine', 'GrimHEX', 'Stanton', 12, 'todo'], [2, 1, 'mission', 'Bunker räumen', 'Daymar', 'Stanton', null, 'todo'],
    ].map(([e, ord, kind, label, location, system, qty, state]) => ({ einsatz_id: id('f', e), user_id: uid, ord, kind, label, location, system, class_name: null, qty, supply_id: null, mission_ref: null, state, done_at: state === 'done' ? iso(3600e3) : null, done_by: state === 'done' ? 'live' : null, event_id: null, area: null, created_at: iso(DAY), updated_at: iso(DAY) })),
    hq_inventory_removals: [
      ['take', 'MedPen (Hemozal)', 4, 'Area18', 2], ['add', 'Gold', 38, 'Lorville', 5], ['move', 'Titanium', 24, 'Everus Harbor', 26],
    ].map(([kind, name, qty, location, h], i) => ({ user_id: uid, id: id('9', i + 1), at: iso(h * 3600e3), location, name, class_name: null, qty, unit: name.startsWith('Med') ? 'pcs' : 'scu', quality: null, kind, from_location: kind === 'move' ? 'Lorville' : null })),
    hq_work_orders: [
      { user_id: uid, id: id('8', 1), einsatz_id: null, kind: 'ship', name: 'Lyria-Schicht', status: 'refining', refinery_id: 'arc_l1', method_id: 'dinyx', refine_started_at: iso(2 * 3600e3), refine_minutes: 300, refine_fee: 42000, refine_fee_typed: false, refine_minutes_typed: false, share_mode: 'equal', shortfall_rule: 'split', sale_estimate: 1280000, sold_for: null, sold_at: null, paid_at: null, deleted_at: null, ...stamps(0.1) },
    ],
    hq_work_order_lines: [{ order_id: id('8', 1), user_id: uid, ord: 0, material_id: 'quantanium', qty: 32 }],
    hq_work_order_crew: [{ order_id: id('8', 1), user_id: uid, id: id('7', 1), ord: 0, is_owner: true, member_user_id: null, name: null, role: 'pilot', shares: 1, payout: 0, paid: false }],
  };

  // Newest first. Timeline of the running session, then a month of evenings (the logbook's sessions).
  const ev = [];
  const push = (agoMs, type, data = {}) => ev.push({ user_id: uid, id: `ev${ev.length}`, type, data, at: iso(agoMs), applied: null, undone: false, synced_at: iso(agoMs), updated_at: iso(agoMs) });
  const live = mode === 'live';
  if (live) {
    push(2 * 60e3, 'shop.purchase', { kind: 'buy', item: 'Omnisky VI Cannon', price: 18400, unitPrice: 9200, quantity: 2, shop: 'Centermass', result: 'Success' });
    push(9 * 60e3, 'armistice.entered'); push(11 * 60e3, 'qt.arrived', { ship: 'ANVL_F7C_Hornet_Mk2' });
    push(24 * 60e3, 'contract.completed', { name: 'Call to Arms', missionId: 'm1' }); push(41 * 60e3, 'blueprint.received', { name: 'P4-AR Rifle' });
    push(70 * 60e3, 'contract.accepted', { name: 'HRT: Vyk Senara', missionId: 'm2' }); push(96 * 60e3, 'session.joined');
  }
  for (let d = 1; d < 29; d += 1) {
    if (d % 3 === 0) continue;
    const base = d * DAY;
    push(base, 'session.quit');
    push(base + 20 * 60e3, 'shop.purchase', { kind: 'sell', item: 'Laranite', price: 210000 + ((d * 73) % 9) * 31000, quantity: 32, shop: 'TDD', result: 'Success' });
    push(base + 50 * 60e3, 'contract.completed', { name: 'Bounty: MRT', missionId: `q${d}` });
    push(base + 80 * 60e3, 'qt.arrived', { ship: d % 2 ? 'ANVL_F7C_Hornet_Mk2' : 'RSI_Constellation_Andromeda' });
    if (d % 4 === 0) push(base + 95 * 60e3, 'incapacitated');
    push(base + 110 * 60e3, 'inventory.opened', { location: d % 2 ? 'Stanton1_Lorville' : 'Stanton3_Area18' });
    push(base + 150 * 60e3, 'session.joined');
  }
  tables.hq_live_events = ev;
  tables.hq_live_state = [{ user_id: uid, created_at: iso(30 * DAY), updated_at: iso(live ? 20e3 : DAY), state: {
    location: { name: 'Area18', system: 'Stanton' }, currentShip: { name: 'Anvil F7C Hornet Mk II' }, sessionStartedAt: iso(96 * 60e3),
    contracts: live ? [{ missionId: 'm2', name: 'HRT: Vyk Senara', acceptedAt: iso(70 * 60e3), objective: 'Ziel lokalisieren' }, { missionId: 'm3', name: 'Fracht nach Orison', acceptedAt: iso(50 * 60e3), objective: null }] : [],
    presence: { gameRunning: live, at: iso(live ? 20e3 : DAY) },
    ...(live ? { game: { live: true, ship: { name: 'Anvil F7C Hornet Mk II' }, fuel: { hydrogen: 0.72, quantum: 0.41 }, shields: { level: 0.96, hull: 0.88 }, vitals: { health: 1, oxygen: 0.93, hunger: 0.62, thirst: 0.48 },
      place: { name: 'Area18', path: ['Stanton', 'ArcCorp', 'Area18'], jurisdiction: 'UEE', armistice: true }, quantum: { state: 'idle', destination: 'Crusader', etaSeconds: 214 },
      contract: { title: 'HRT: Vyk Senara', objective: 'Ziel lokalisieren', completed: 1, total: 3, endsAt: iso(-42 * 60e3) }, money: { uec: 4283120, crimeStat: 0 }, pilot: { name: 'Jerry' }, role: { crewRole: 'pilot', seatName: 'Pilot' }, net: { shardName: 'EU-1A-120', pingMs: 34 } } } : {}),
  } }];

  // Like the rpc: 7d by day, 30d and 90d by week (bucket = Monday).
  const monday = (new Date().getUTCDay() + 6) % 7;
  let unit = 1;
  const series = (n, f) => Array.from({ length: n }, (_, i) => ({ bucket: day(unit === 1 ? n - 1 - i : monday + (n - 1 - i) * 7), value: f(i) })).filter((p) => p.value !== 0);
  const hq_stats = ({ p_range = '30d' } = {}) => {
    const n = p_range === '7d' ? 7 : p_range === '30d' ? 5 : 13, k = p_range === '7d' ? 1 : 4;
    unit = p_range === '7d' ? 1 : 7;
    const net = (i) => Math.round((Math.sin(i / 1.3) + 0.55) * 210000) * k;
    const s = series(n, net), sum = (l) => l.reduce((a, p) => a + p.value, 0);
    const m = series(n, (i) => (i * 5) % 7), f = series(n, (i) => (i % 6 === 0 ? 1 : 0)), one = (q) => series(n, (i) => (i % q === 1 ? 1 + (i % 2) : 0));
    const w = p_range === '7d' ? 'day' : 'week';
    return { range: p_range, bucket: w, auec: { earned: sum(s) + 1840000, spent: 1840000, net: sum(s), series: s }, missions: { total: sum(m), series: m }, contracts: { failed: 3, abandoned: 2, series: f },
      deaths_claims: { deaths: sum(one(5)), claims: sum(one(8)), series: one(5).map((p) => ({ bucket: p.bucket, deaths: p.value, claims: p.value > 1 ? 1 : 0 })) }, crimestat: { total: sum(one(11)), series: one(11) },
      refinery: { total: sum(one(4)), series: one(4) }, blueprints: { total: sum(one(3)), series: one(3) }, fines: { total: 2, amount: 12500, series: one(14) }, fuel: { total: sum(one(9)), series: one(9) } };
  };
  tables.ship_skins_index = blueprintIndex;
  return { uid, blueprintSvg, tables, rpc: { hq_stats, list_my_friend_edges: () => [
    { user_id: id('6', 1), username: 'kestrel', display_name: 'Kestrel', status: 'accepted', direction: 'out', created_at: iso(30 * DAY), updated_at: iso(DAY) },
    { user_id: id('6', 2), username: 'mira', display_name: 'Mira', status: 'accepted', direction: 'in', created_at: iso(20 * DAY), updated_at: iso(DAY) },
  ] } };
};
