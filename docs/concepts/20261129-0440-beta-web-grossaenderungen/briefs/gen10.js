// Generates rounds/10.html (concept round 10, route finder click-dummies). Run: node gen10.js <out>
'use strict';
const fs = require('fs');
const OUT = process.argv[2];

// ---------- example data (all figures are invented example values) ----------
const P = {
  a18: { name: 'Area 18', sys: 'ArcCorp', slug: 'area-18-tdd' },
  orison: { name: 'Orison', sys: 'Crusader', slug: 'orison-tdd' },
  lorville: { name: 'Lorville', sys: 'Hurston', slug: 'lorville-tdd' },
  nb: { name: 'New Babbage', sys: 'microTech', slug: 'new-babbage-tdd' },
  baijini: { name: 'Baijini Point', sys: 'ArcCorp', slug: 'baijini-point' },
  am045: { name: 'ArcCorp Mining Area 045', sys: 'Wala', slug: 'arccorp-mining-area-045' },
  am056: { name: 'ArcCorp Mining Area 056', sys: 'Wala', slug: 'arccorp-mining-area-056' },
  shubin: { name: 'Shubin Mining SAL-2', sys: 'Lyria', slug: 'shubin-mining-sal-2' },
  checkmate: { name: 'Checkmate', sys: 'Pyro', slug: 'checkmate' },
  ruin: { name: 'Ruin Station', sys: 'Pyro', slug: 'ruin-station' },
};
const side = (p, price, age, stale, extra) => ({ p: P[p], price, age, stale: !!stale, extra: extra || '' });

const R = {
  MED: { c: 'Medical Supplies', buy: side('a18', '1.900', 'vor 2 Std.'), sell: side('orison', '2.600', 'vor 5 Tagen', true),
    load: '120', cap: 'Frachtraum', inv: '228.000', rev: '312.000', profit: '84.000', margin: '37 %', near: 'selbes Sternsystem' },
  AGR: { c: 'Agricium', buy: side('am045', '2.500', 'vor 2 Std.'), sell: side('lorville', '3.000', 'vor 5 Std.'),
    load: '120', cap: 'Frachtraum', inv: '300.000', rev: '360.000', profit: '60.000', margin: '20 %', near: 'selbes Sternsystem' },
  DIA: { c: 'Diamond', buy: side('baijini', '7.000', 'vor 1 Std.'), sell: side('nb', '7.900', 'vor 3 Std.'),
    load: '57', cap: 'Budget', inv: '399.000', rev: '450.300', profit: '51.300', margin: '13 %', near: 'selbes Sternsystem' },
  BER: { c: 'Beryl', buy: side('shubin', '2.600', 'vor 4 Std.'), sell: side('a18', '3.000', 'vor 1 Std.'),
    load: '120', cap: 'Frachtraum', inv: '312.000', rev: '360.000', profit: '48.000', margin: '15 %', near: 'selbes Planetensystem' },
  LAR: { c: 'Laranite', buy: side('am056', '2.800', 'vor 6 Std.', false, 'Bestand 70 SCU'), sell: side('baijini', '3.400', 'vor 2 Std.'),
    load: '70', cap: 'Bestand', inv: '196.000', rev: '238.000', profit: '42.000', margin: '21 %', near: 'selbes Planetensystem' },
  GOLD: { c: 'Gold', buy: side('checkmate', '5.000', 'vor 3 Std.'), sell: side('a18', '5.900', 'vor 2 Std.'),
    load: '80', cap: 'Budget', inv: '400.000', rev: '472.000', profit: '72.000', margin: '18 %', near: 'Sprung nötig', jump: true },
  MEDL: { c: 'Medical Supplies', buy: side('a18', '1.900', 'vor 2 Std.'), sell: side('lorville', '2.200', 'vor 4 Std.'),
    load: '120', cap: 'Frachtraum', inv: '228.000', rev: '264.000', profit: '36.000', margin: '16 %', near: 'selbes Sternsystem' },
};
const cut = (r, o) => Object.assign({}, r, o);
const LISTS = {
  def: [R.MED, R.AGR, R.DIA, R.BER, R.LAR],
  cut: [
    cut(R.DIA, { load: '46', cap: 'Frachtraum', inv: '322.000', rev: '363.400', profit: '41.400' }),
    cut(R.MED, { load: '46', inv: '87.400', rev: '119.600', profit: '32.200' }),
    cut(R.LAR, { load: '46', cap: 'Frachtraum', inv: '128.800', rev: '156.400', profit: '27.600' }),
    cut(R.AGR, { load: '46', inv: '115.000', rev: '138.000', profit: '23.000' }),
    cut(R.BER, { load: '46', inv: '119.600', rev: '138.000', profit: '18.400' }),
  ],
  egal: [R.MED, R.GOLD, R.AGR, R.DIA, R.BER],
  fresh: [R.AGR, R.DIA, R.BER, R.LAR, R.MEDL],
};

// Design 3: what each start offers (left) and where to bring the picked commodity (right)
const dest = (p, price, age, stale, load, cap, profit, margin, near, extra) => ({ p: P[p], price, age, stale: !!stale, load, cap, profit, margin, near, extra: extra || '' });
const D3 = {
  def: {
    goods: [['Medical Supplies', 'a18', '1.900', '84.000'], ['Agricium', 'am045', '2.500', '60.000'], ['Diamond', 'baijini', '7.000', '51.300'], ['Beryl', 'shubin', '2.600', '48.000'], ['Laranite', 'am056', '2.800', '42.000', 'Bestand 70 SCU']],
    pick: 'Medical Supplies', from: 'a18', price: '1.900',
    dests: [
      dest('orison', '2.600', 'vor 5 Tagen', true, '120', 'Frachtraum', '84.000', '37 %', 'selbes Sternsystem'),
      dest('lorville', '2.200', 'vor 4 Std.', false, '120', 'Frachtraum', '36.000', '16 %', 'selbes Sternsystem'),
      dest('nb', '2.150', 'vor 9 Std.', false, '120', 'Frachtraum', '30.000', '13 %', 'selbes Sternsystem'),
      dest('ruin', '2.300', 'vor 1 Std.', false, '40', 'Nachfrage', '16.000', '21 %', 'Sprung nötig', 'Nachfrage 40 SCU'),
    ],
  },
  cut: {
    goods: [['Diamond', 'baijini', '7.000', '41.400'], ['Medical Supplies', 'a18', '1.900', '32.200'], ['Laranite', 'am056', '2.800', '27.600', 'Bestand 70 SCU'], ['Agricium', 'am045', '2.500', '23.000'], ['Beryl', 'shubin', '2.600', '18.400']],
    pick: 'Diamond', from: 'baijini', price: '7.000',
    dests: [
      dest('nb', '7.900', 'vor 3 Std.', false, '46', 'Frachtraum', '41.400', '13 %', 'selbes Sternsystem'),
      dest('lorville', '7.350', 'vor 7 Std.', false, '46', 'Frachtraum', '16.100', '5 %', 'selbes Sternsystem'),
      dest('orison', '7.300', 'vor 2 Tagen', false, '46', 'Frachtraum', '13.800', '4 %', 'selbes Sternsystem'),
    ],
  },
  egal: {
    goods: [['Medical Supplies', 'a18', '1.900', '84.000'], ['Gold', 'checkmate', '5.000', '72.000'], ['Agricium', 'am045', '2.500', '60.000'], ['Diamond', 'baijini', '7.000', '51.300'], ['Beryl', 'shubin', '2.600', '48.000']],
    pick: 'Medical Supplies', from: 'a18', price: '1.900',
  },
  fresh: {
    goods: [['Agricium', 'am045', '2.500', '60.000'], ['Diamond', 'baijini', '7.000', '51.300'], ['Beryl', 'shubin', '2.600', '48.000'], ['Laranite', 'am056', '2.800', '42.000', 'Bestand 70 SCU'], ['Medical Supplies', 'a18', '1.900', '36.000']],
    pick: 'Agricium', from: 'am045', price: '2.500',
    dests: [
      dest('lorville', '3.000', 'vor 5 Std.', false, '120', 'Frachtraum', '60.000', '20 %', 'selbes Sternsystem'),
      dest('orison', '2.800', 'vor 8 Std.', false, '120', 'Frachtraum', '36.000', '12 %', 'selbes Sternsystem'),
      dest('checkmate', '2.700', 'vor 3 Std.', false, '120', 'Frachtraum', '24.000', '8 %', 'Sprung nötig'),
    ],
    hidden: '1 Ziel mit altem Preis ausgeblendet (Port Tressler)',
  },
};
D3.egal.dests = D3.def.dests;

// ---------- screen states ----------
const S = [
  { k: 1, label: 'Eingabe', ship: null, place: null, budget: null, fresh: false, list: null },
  { k: 2, label: 'Erste Liste', ship: 'fl', place: 'a18', budget: '400', fresh: false, list: 'def', count: '5 von 23 Paaren' },
  { k: 3, label: 'Kleineres Schiff', ship: 'cb', place: 'a18', budget: '400', fresh: false, list: 'cut', count: '5 von 23 Paaren' },
  { k: 4, label: 'Startort egal', ship: 'fl', place: 'egal', budget: '400', fresh: false, list: 'egal', count: '5 von 41 Paaren' },
  { k: 5, label: 'Paar offen', ship: 'fl', place: 'a18', budget: '400', fresh: false, list: 'def', count: '5 von 23 Paaren', open: true },
  { k: 6, label: 'Frischefilter an', ship: 'fl', place: 'a18', budget: '400', fresh: true, list: 'fresh', count: '5 von 19 Paaren · 4 mit altem Preis ausgeblendet' },
  { k: 7, label: 'Budget zu klein', ship: 'fl', place: 'a18', budget: '1', fresh: false, list: 'none' },
];
const sid = (d, k) => `r10-d${d}-s${k}`;
const SHIP = { fl: 'Freelancer MAX · 120 SCU', cb: 'Cutlass Black · 46 SCU' };
const PLACE = { a18: 'Area 18 · ArcCorp', egal: 'egal' };
const BUDGET = { '400': '400.000', '1': '1.000' };
const LINK = { ship: { fl: 2, cb: 3 }, place: { a18: 2, egal: 4 }, budget: { '400': 2, '1': 7 } };

const chip = (d, label, to, on) => `<button type="button" class="d10-chip" aria-pressed="${on ? 'true' : 'false'}" data-screen-link="${sid(d, to)}">${label}</button>`;
const shipChips = (d, s) => chip(d, 'Freelancer MAX · 120 SCU', LINK.ship.fl, s.ship === 'fl') + chip(d, 'Cutlass Black · 46 SCU', LINK.ship.cb, s.ship === 'cb');
const placeChips = (d, s) => chip(d, 'Area 18', LINK.place.a18, s.place === 'a18') + chip(d, 'egal', LINK.place.egal, s.place === 'egal');
const budgetChips = (d, s) => chip(d, '400.000', LINK.budget['400'], s.budget === '400') + chip(d, '1.000', LINK.budget['1'], s.budget === '1');
const field = (val, ph, cls) => `<span class="d10-input${cls ? ' ' + cls : ''}" role="textbox" aria-readonly="true">${val ? val : `<span class="d10-ph">${ph}</span>`}</span>`;
const freshSwitch = (d, s) => `<button type="button" class="d10-switch" role="switch" aria-checked="${s.fresh}" data-screen-link="${sid(d, s.fresh ? 2 : 6)}"><span class="d10-switch-box" aria-hidden="true"></span>Nur frische Preise (letzte 72 h)</button>`;
const selfA = (d, s, href, text, cls) => `<a class="${cls || 'd10-link'}" href="${href}" data-screen-link="${sid(d, s.k)}">${text}</a>`;
const shopA = (d, s, p, text) => selfA(d, s, `/codex/shops/${p.slug}`, text || `${p.name} ›`);
const NOTE = 'Prototyp: Vorgaben statt freier Eingabe. Jede Wahl zeigt ein vorbereitetes Beispiel, die übrigen Eingaben springen dabei auf Freelancer MAX · Area 18 · 400.000 aUEC; ein getipptes Budget rastet auf die nächste Vorgabe ein. Öffnen lässt sich das oberste Paar der ersten Liste.';

const head = (d, s) => `
      <header class="d10-head">
        <nav class="d10-crumbs" aria-label="Brotkrumen">${selfA(d, s, '/codex', 'Codex')} <span aria-hidden="true">›</span></nav>
        <div class="d10-head-row">
          <div class="d10-head-text">
            <p class="d10-eyebrow">Codex · Werkzeug</p>
            <h1 class="d10-h1">Handelsrouten</h1>
            <p class="d10-sub">Welche Fracht lohnt sich für dein Schiff ab deinem Standort? Die besten Kauf- und Verkaufspaare, jeder Preis mit seinem Alter.</p>
          </div>
          <div class="d10-aside">
            <span class="d10-tag">Beispielwerte</span>
            ${selfA(d, s, '/codex/commodities', 'Zur Warenpreis-Tabelle ›')}
          </div>
        </div>
      </header>`;

const ageSpan = (x) => x.stale ? `<span class="d10-age d10-stale">${x.age} · alt</span>` : `<span class="d10-age">${x.age}</span>`;
const capTxt = (r) => r.cap;

const detail = (d, s, closeTo) => {
  const r = R.MED;
  return `<div class="d10-detail" aria-label="Paar im Detail">
          <div class="d10-detail-head">
            <p class="d10-detail-title">Medical Supplies · Area 18 → Orison</p>
            <button type="button" class="d10-btn" data-screen-link="${sid(d, closeTo)}">Schließen</button>
          </div>
          <div class="d10-detail-grid">
            <div class="d10-detail-box">
              <p class="d10-k">Kaufen</p>
              <p><b class="d10-price">1.900</b> <small>aUEC je SCU</small> in ${r.buy.p.name} · ${r.buy.p.sys}</p>
              <p>${ageSpan(r.buy)} · Bestand: nicht gemeldet</p>
              <p class="d10-check">${shopA(d, s, r.buy.p, 'Preis prüfen in Area 18 ›')}</p>
            </div>
            <div class="d10-detail-box">
              <p class="d10-k">Verkaufen</p>
              <p><b class="d10-price">2.600</b> <small>aUEC je SCU</small> in ${r.sell.p.name} · ${r.sell.p.sys}</p>
              <p>${ageSpan(r.sell)} · Nachfrage: nicht gemeldet</p>
              <p class="d10-warnline">Der Verkaufspreis ist älter als 72 Stunden: Prüf ihn vor dem Abflug.</p>
              <p class="d10-check">${shopA(d, s, r.sell.p, 'Preis prüfen in Orison ›')}</p>
            </div>
            <div class="d10-detail-box d10-detail-wide">
              <p class="d10-k">So entsteht die Ladung</p>
              <p>Der kleinste dieser Werte zählt: Frachtraum <b>120 SCU</b> · Budget 400.000 ÷ 1.900 = 210 SCU · Bestand in Area 18: nicht gemeldet · Nachfrage in Orison: nicht gemeldet.</p>
              <p>Ladung <b>120 SCU</b> (Frachtraum) · Einsatz 120 × 1.900 = <b>228.000</b> · Erlös 120 × 2.600 = <b>312.000</b> · Gewinn je Flug <b class="d10-plus">+84.000 aUEC</b> · Marge 37 %</p>
              <p>Nähe: ArcCorp → Crusader, selbes Sternsystem, kein Sprung. Flugzeit: unbekannt; einen Gewinn je Stunde zeigt die App erst mit echten Entfernungen.</p>
            </div>
          </div>
        </div>`;
};

const emptyState = (d) => `<div class="d10-card d10-empty">
          <p class="d10-empty-title">Kein Paar passt zu 1.000 aUEC</p>
          <p class="d10-hint">Ab Area 18 kostet die günstigste lohnende Ware 1.900 aUEC je SCU (Medical Supplies): Mit 1.000 aUEC kaufst du nicht einmal 1 SCU.</p>
          <div class="d10-actions">
            <button type="button" class="d10-btn" data-screen-link="${sid(d, 2)}">Budget auf 400.000 setzen</button>
            <button type="button" class="d10-btn" data-screen-link="${sid(d, 1)}">Eingaben zurücksetzen</button>
          </div>
        </div>`;

const anno = (id, n, target, sideName, x, y, q) => `
        <div class="anno" data-anno="${id}" data-anno-side="${sideName}" data-anno-target="${target}" style="--anno-x:${x}%;--anno-y:${y}%">
          <button class="anno-pin" type="button" data-anno-pin="${id}" aria-expanded="false" aria-controls="anno-bubble-${id}" aria-label="{{anno.pin_label}}">${n}</button>
          <div class="anno-bubble" id="anno-bubble-${id}" data-anno-bubble="${id}" data-open="false">
            <button type="button" class="anno-bubble-summary" data-anno-summary="${id}" aria-expanded="false" aria-controls="anno-bubble-${id}">
              <span class="anno-bubble-question">${q}</span>
            </button>
            <div class="anno-bubble-body">
              <textarea class="anno-answer" data-comment="anno-${id}" data-annotation="${id}" data-attachable placeholder="{{anno.answer_placeholder}}"></textarea>
              <div class="attach-slot" data-attach-slot="anno-${id}"></div>
            </div>
          </div>
        </div>`;
const annoLayer = (items) => `
      <div class="anno-layer" data-anno-layer>${items.join('')}
      </div>`;

// ---------- design 1 · Rangliste ----------
function d1Inputs(s) {
  const d = 1;
  return `<div class="d10-card d101-inputs" role="group" aria-label="Eingaben">
          <div class="d101-fields">
            <div class="d10-field">
              <span class="d10-label">Schiff aus deinem Hangar</span>
              <div class="d10-chips">${shipChips(d, s)}</div>
              <div class="d10-inline"><span class="d10-label">oder SCU von Hand</span>${field('', 'z. B. 96', 'd10-input-sm')}</div>
            </div>
            <div class="d10-field">
              <span class="d10-label">Startort</span>
              ${field(s.place ? PLACE[s.place] : '', 'Ort suchen …', 'd10-search')}
              <div class="d10-chips">${placeChips(d, s)}</div>
            </div>
            <div class="d10-field">
              <span class="d10-label">Budget</span>
              <div class="d10-inline">${field(s.budget ? BUDGET[s.budget] : '', 'aUEC', 'd10-input-sm')}<span class="d10-unit">aUEC</span></div>
              <div class="d10-chips">${budgetChips(d, s)}</div>
            </div>
          </div>
          <div class="d101-filterrow" role="group" aria-label="Filter">
            ${freshSwitch(d, s)}
            <span class="d10-chip d10-chip-static" aria-disabled="true">Nur im selben System</span>
            <span class="d101-sortnote">Sortiert nach Gewinn je Flug</span>
          </div>
          <p class="d10-note">${NOTE} Spaltenköpfe und „Nur im selben System“ sind im Prototyp nicht verdrahtet.</p>
        </div>`;
}
function d1Row(s, r, i) {
  const d = 1;
  const open = s.k === 2 && i === 0;
  const isOpen = s.open && i === 0;
  const go = open ? `<button type="button" class="d101-go" data-screen-link="${sid(d, 5)}" aria-label="Paar öffnen">›</button>` : (isOpen ? `<button type="button" class="d101-go" data-screen-link="${sid(d, 2)}" aria-label="Paar schließen">‹</button>` : '');
  const sideCell = (x, l) => `<td data-l="${l}"><span class="d10-place">${x.p.name}</span> <span class="d10-sys">${x.p.sys}</span><br><b class="d10-price">${x.price}</b> <small>aUEC</small> · ${ageSpan(x)}${x.extra ? `<br><span class="d10-age">${x.extra}</span>` : ''}</td>`;
  let html = `<tr${isOpen ? ' class="d101-row-open"' : ''}>
                <th scope="row">${r.c}</th>
                ${sideCell(r.buy, 'Kaufen bei')}
                ${sideCell(r.sell, 'Verkaufen bei')}
                <td data-l="Ladung" class="d10-num"><b>${r.load} SCU</b><br><span class="d101-cap d10-cap">${capTxt(r)}</span></td>
                <td data-l="Einsatz" class="d10-num">${r.inv}</td>
                <td data-l="Gewinn je Flug" class="d10-num"><b class="d10-plus">+${r.profit}</b></td>
                <td data-l="Marge" class="d10-num">${r.margin}</td>
                <td data-l="Nähe"><span class="d10-near${r.jump ? ' d10-jump' : ''}">${r.near}</span></td>
                <td class="d101-gocell">${go}</td>
              </tr>`;
  if (isOpen) html += `
              <tr class="d101-detailrow"><td colspan="9">${detail(d, s, 2)}</td></tr>`;
  return html;
}
function d1Body(s) {
  const d = 1;
  if (!s.list) return `<div class="d10-card d10-empty d101-start">
          <p class="d10-empty-title">Noch keine Liste</p>
          <p class="d10-hint">Wähle Schiff, Startort und Budget. Die besten Kauf- und Verkaufspaare erscheinen hier als Tabelle, sortiert nach Gewinn je Flug, und rechnen bei jeder Änderung neu.</p>
        </div>`;
  if (s.list === 'none') return emptyState(d);
  const rows = LISTS[s.list].map((r, i) => d1Row(s, r, i)).join('\n');
  return `<section class="d10-card d101-result" aria-label="Paare">
          <p class="d10-count">${s.count}</p>
          <div class="d101-scroll">
            <table class="d101-tbl">
              <thead><tr>
                <th scope="col"><button type="button" class="d101-sort">Ware</button></th>
                <th scope="col"><button type="button" class="d101-sort">Kaufen bei</button></th>
                <th scope="col"><button type="button" class="d101-sort">Verkaufen bei</button></th>
                <th scope="col" class="d10-num"><button type="button" class="d101-sort">Ladung</button></th>
                <th scope="col" class="d10-num"><button type="button" class="d101-sort">Einsatz</button></th>
                <th scope="col" class="d10-num" aria-sort="descending"><button type="button" class="d101-sort d101-on">Gewinn je Flug <span aria-hidden="true">▼</span></button></th>
                <th scope="col" class="d10-num"><button type="button" class="d101-sort">Marge</button></th>
                <th scope="col"><button type="button" class="d101-sort">Nähe</button></th>
                <th scope="col"><span class="d10-sr">Öffnen</span></th>
              </tr></thead>
              <tbody>
${rows}
              </tbody>
            </table>
          </div>
          <p class="d10-attr">Preise: Community-Daten von UEX, über unseren Proxy gelesen. Alle Werte im Prototyp sind Beispielwerte.</p>
        </section>`;
}
const d1Screen = (s) => `
    <section id="${sid(1, s.k)}" data-nav-label="${s.label}" data-screen${s.k === 1 ? ' data-screen-active="true"' : ' hidden'}>
      <div class="d10-app d101"><div class="d10-page">${head(1, s)}
        ${d1Inputs(s)}
        ${d1Body(s)}
      </div></div>${s.k === 2 ? annoLayer([
    anno('r10-d1-s2-a1', 1, '.d101-cap', 'bottom', 52, 52, 'Reicht das Wort unter der Ladung („Frachtraum“, „Budget“, „Bestand“), oder willst du die Rechnung schon in der Zeile sehen?'),
    anno('r10-d1-s2-a2', 2, '.d101-tbl thead', 'bottom', 40, 46, 'Acht Spalten je Paar: Fehlt dir eine, oder kann eine weg, etwa Einsatz oder Nähe?'),
    anno('r10-d1-s2-a3', 3, '.d10-stale', 'left', 30, 56, 'Ein alter Preis ist nur am Preis markiert. Reicht das, oder soll die ganze Zeile zurücktreten?'),
  ]) : ''}
    </section>`;

// ---------- design 2 · Routenkarten ----------
function d2Inputs(s) {
  const d = 2;
  const slot = (v, ph) => v ? `<span class="d102-slot">${v}</span>` : `<span class="d102-slot d102-slot-empty">${ph}</span>`;
  return `<div class="d10-card d102-ask" role="group" aria-label="Eingaben">
          <p class="d102-say">Ich fliege ${slot(s.ship ? SHIP[s.ship] : '', 'Schiff')} ab ${slot(s.place ? (s.place === 'egal' ? 'irgendwo' : 'Area 18') : '', 'Startort')} mit ${slot(s.budget ? BUDGET[s.budget] + ' aUEC' : '', 'Budget')}.</p>
          <div class="d102-pick">
            <div class="d10-field"><span class="d10-label">Schiff aus deinem Hangar</span><div class="d10-chips">${shipChips(d, s)}</div><div class="d10-inline"><span class="d10-label">oder SCU</span>${field('', 'z. B. 96', 'd10-input-sm')}</div></div>
            <div class="d10-field"><span class="d10-label">Startort</span><div class="d10-chips">${placeChips(d, s)}</div>${field('', 'Ort suchen …', 'd10-search')}</div>
            <div class="d10-field"><span class="d10-label">Budget</span><div class="d10-chips">${budgetChips(d, s)}</div><div class="d10-inline">${field('', 'eigener Betrag', 'd10-input-sm')}<span class="d10-unit">aUEC</span></div></div>
          </div>
          <div class="d102-foot">
            ${freshSwitch(d, s)}
            ${s.k === 1 ? `<button type="button" class="d10-primary" data-screen-link="${sid(d, 2)}">Routen berechnen</button>` : ''}
          </div>
          <p class="d10-note">${NOTE}</p>
        </div>`;
}
function d2Card(s, r, i, big) {
  const d = 2;
  const go = (s.k === 2 && i === 0) ? `<button type="button" class="d10-btn d102-open" data-screen-link="${sid(d, 5)}">Details ›</button>` : '';
  if (!big) return `<li class="d102-row">
              <span class="d102-rank">${i + 1}</span>
              <span class="d102-row-main"><b>${r.c}</b> · kaufen in ${r.buy.p.name} → verkaufen in ${r.sell.p.name}<br><span class="d102-line">${r.load} SCU · begrenzt durch ${r.cap} · Kauf ${ageSpan(r.buy)} · Verkauf ${ageSpan(r.sell)} · <span class="d10-near${r.jump ? ' d10-jump' : ''}">${r.near}</span></span></span>
              <b class="d10-plus d102-row-fig">+${r.profit}</b>
            </li>`;
  return `<article class="d102-card">
              <header class="d102-card-head"><span class="d102-rank">${i + 1}</span><h3 class="d102-ware">${r.c}</h3><span class="d10-near${r.jump ? ' d10-jump' : ''}">${r.near}</span></header>
              <p class="d102-sentence-line">Kaufen in <b>${r.buy.p.name}</b> für ${r.buy.price} → verkaufen in <b>${r.sell.p.name}</b> für ${r.sell.price} aUEC je SCU</p>
              <p class="d102-figure"><span class="d10-plus">+${r.profit}</span> <small>aUEC je Flug</small></p>
              <p class="d102-line">${r.load} SCU · begrenzt durch ${r.cap} · Einsatz ${r.inv} · Marge ${r.margin}</p>
              <p class="d102-line">Kaufpreis ${ageSpan(r.buy)} · Verkaufspreis ${ageSpan(r.sell)}${r.buy.extra ? ` · ${r.buy.extra}` : ''}</p>
              <p class="d102-check">Preis prüfen: ${shopA(d, s, r.buy.p)} ${shopA(d, s, r.sell.p)}</p>
              ${go}
            </article>`;
}
function d2Body(s) {
  const d = 2;
  if (!s.list) return `<div class="d10-card d10-empty d102-start">
          <p class="d10-empty-title">Drei Angaben, dann die besten Paare</p>
          <p class="d10-hint">Ergänze den Satz oben und tippe „Routen berechnen“. Die drei besten Paare erscheinen als große Karten, die weiteren als Zeilen darunter.</p>
        </div>`;
  if (s.list === 'none') return emptyState(d);
  const L = LISTS[s.list];
  const top = L.slice(0, 3).map((r, i) => d2Card(s, r, i, true)).join('\n');
  const more = L.slice(3).map((r, i) => d2Card(s, r, i + 3, false)).join('\n');
  return `${s.open ? detail(d, s, 2) : ''}
        <section class="d102-result${s.open ? ' d102-dim' : ''}" aria-label="Paare">
          <p class="d10-count">${s.count} · sortiert nach Gewinn je Flug</p>
          <div class="d102-top">
${top}
          </div>
          <ol class="d102-rows">
${more}
          </ol>
          <p class="d10-attr">Preise: Community-Daten von UEX, über unseren Proxy gelesen. Alle Werte im Prototyp sind Beispielwerte.</p>
        </section>`;
}
const d2Screen = (s) => `
    <section id="${sid(2, s.k)}" data-nav-label="${s.label}" data-screen${s.k === 1 ? ' data-screen-active="true"' : ' hidden'}>
      <div class="d10-app d102"><div class="d10-page">${head(2, s)}
        ${d2Inputs(s)}
        ${d2Body(s)}
      </div></div>${s.k === 2 ? annoLayer([
    anno('r10-d2-s2-a1', 1, '.d102-top', 'top', 50, 52, 'Die drei besten Paare groß, der Rest als Zeilen: Ist drei die richtige Zahl?'),
    anno('r10-d2-s2-a2', 2, '.d102-sentence-line', 'right', 30, 60, 'Liest sich „Kaufen in … → verkaufen in …“ vor dem Abflug schneller als eine Tabellenzeile?'),
    anno('r10-d2-s2-a3', 3, '.d102-check', 'bottom', 30, 72, '„Preis prüfen“ führt zu beiden Shop-Seiten. Brauchst du die Links auf jeder Karte oder nur im geöffneten Paar?'),
  ]) : ''}
    </section>`;

// ---------- design 3 · Ab hier ----------
function d3Inputs(s) {
  const d = 3;
  return `<div class="d10-card d103-where" role="group" aria-label="Eingaben">
          <p class="d103-step"><span class="d103-n">1</span> Wo bist du gerade?</p>
          <div class="d103-placeline">${field(s.place ? PLACE[s.place] : '', 'Station, Stadt oder Außenposten suchen …', 'd10-search d103-bigsearch')}<div class="d10-chips">${placeChips(d, s)}</div></div>
          <div class="d103-small">
            <div class="d10-field"><span class="d10-label">Schiff</span><div class="d10-chips">${shipChips(d, s)}</div></div>
            <div class="d10-field"><span class="d10-label">Budget</span><div class="d10-inline">${field(s.budget ? BUDGET[s.budget] : '', 'aUEC', 'd10-input-sm')}<span class="d10-unit">aUEC</span>${budgetChips(d, s)}</div></div>
            ${freshSwitch(d, s)}
          </div>
          <p class="d10-note">${NOTE} In Schritt 2 ist im Prototyp nur die oberste Ware gewählt.</p>
        </div>`;
}
function d3Body(s) {
  const d = 3;
  if (!s.list) return `<div class="d10-card d10-empty d103-start">
          <p class="d10-empty-title">Erst der Startort</p>
          <p class="d10-hint">Sag, wo du gerade bist. Links erscheint, was es dort und im selben Planetensystem zu kaufen gibt, je Ware mit dem besten Gewinn; rechts, wohin du die gewählte Ware bringst.</p>
        </div>`;
  if (s.list === 'none') return emptyState(d);
  const V = D3[s.list];
  const goods = V.goods.map((g, i) => `<li><button type="button" class="d103-good" aria-pressed="${i === 0}"><span class="d103-good-main"><b>${g[0]}</b><span class="d10-age">${P[g[1]].name} · ${g[2]} aUEC je SCU${g[4] ? ` · ${g[4]}` : ''}</span></span><span class="d103-good-fig"><span class="d10-k">bestes Ziel</span><b class="d10-plus">+${g[3]}</b></span></button></li>`).join('\n              ');
  const dests = V.dests.map((x, i) => {
    const isOpen = s.open && i === 0;
    const go = (s.k === 2 && i === 0) ? `<button type="button" class="d103-go" data-screen-link="${sid(d, 5)}" aria-label="Ziel öffnen">›</button>` : (isOpen ? `<button type="button" class="d103-go" data-screen-link="${sid(d, 2)}" aria-label="Ziel schließen">‹</button>` : '');
    return `<li class="d103-destrow${isOpen ? ' d103-open' : ''}">
                <span class="d103-rank">${i + 1}</span>
                <span class="d103-dest-main"><b>${x.p.name}</b> <span class="d10-sys">${x.p.sys}</span><br><span class="d10-age">${x.price} aUEC je SCU · </span>${ageSpan(x)}${x.extra ? ` <span class="d10-age">· ${x.extra}</span>` : ''}<br><span class="d10-age">${x.load} SCU · begrenzt durch ${x.cap} · Marge ${x.margin} · </span><span class="d10-near${x.near === 'Sprung nötig' ? ' d10-jump' : ''}">${x.near}</span></span>
                <b class="d10-plus d103-fig">+${x.profit}</b>
                ${go}
              </li>${isOpen ? `\n              <li class="d103-detailrow">${detail(d, s, 2)}</li>` : ''}`;
  }).join('\n              ');
  const hereTitle = s.place === 'egal' ? 'Überall zu kaufen' : 'Hier zu kaufen: Area 18 und das ArcCorp-System';
  return `<div class="d103-cols">
          <section class="d10-card d103-goods" aria-label="Waren am Startort">
            <p class="d103-step"><span class="d103-n">2</span> ${hereTitle}</p>
            <ul class="d103-list">
              ${goods}
            </ul>
          </section>
          <section class="d10-card d103-dest" aria-label="Ziele">
            <p class="d103-step"><span class="d103-n">3</span> Wohin mit ${V.pick}?</p>
            <p class="d10-hint">Gekauft in ${P[V.from].name} für ${V.price} aUEC je SCU${V.hidden ? ` · ${V.hidden}` : ''}</p>
            <ol class="d103-list">
              ${dests}
            </ol>
          </section>
        </div>
        <p class="d10-attr">Preise: Community-Daten von UEX, über unseren Proxy gelesen. Alle Werte im Prototyp sind Beispielwerte. Für die Ziele einer Ware fragt die App je Wahl einmal mehr bei der Preisquelle nach.</p>`;
}
const d3Screen = (s) => `
    <section id="${sid(3, s.k)}" data-nav-label="${s.label}" data-screen${s.k === 1 ? ' data-screen-active="true"' : ' hidden'}>
      <div class="d10-app d103"><div class="d10-page">${head(3, s)}
        ${d3Inputs(s)}
        ${d3Body(s)}
      </div></div>${s.k === 2 ? annoLayer([
    anno('r10-d3-s2-a1', 1, '.d103-bigsearch', 'bottom', 30, 34, 'Der Startort steht groß oben, Schiff und Budget klein darunter. Stimmt diese Gewichtung für dich?'),
    anno('r10-d3-s2-a2', 2, '.d103-goods .d103-good-fig', 'right', 40, 62, 'Links steht je Ware nur der Gewinn ihres besten Ziels. Reicht dir das, um eine Ware zu wählen?'),
    anno('r10-d3-s2-a3', 3, '.d103-dest .d103-fig', 'left', 80, 62, 'Rechts die Ziele der gewählten Ware. Fehlt dir hier etwas, das du vor dem Beladen wissen musst?'),
  ]) : ''}
    </section>`;

// ---------- style ----------
const STYLE = `
  <style>
    /* Round 10 mock: the app's look (dark surfaces, cyan accent, warning amber), drawn in HTML/CSS. */
    .d10-app { --d10-bg: #0b1b27; --d10-panel: #10293a; --d10-panel-2: #133246; --d10-line: rgba(159, 179, 200, .22); --d10-fg0: #e8ebed; --d10-fg1: #c9d6e2; --d10-fg2: #9fb3c8; --d10-accent: #52c1e6; --d10-warn: #f0c27b;
      box-sizing: border-box; min-height: 100%; padding: 76px 24px 48px; background: var(--d10-bg); color: var(--d10-fg1); font: 14px/1.45 Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; text-align: left; }
    .d10-app *, .d10-app *::before, .d10-app *::after { box-sizing: border-box; }
    .d10-app p { margin: 0; }
    .d10-page { max-width: 1180px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .d10-head { display: flex; flex-direction: column; gap: 4px; }
    .d10-crumbs { font-size: 13px; color: var(--d10-fg2); }
    .d10-crumbs a { color: var(--d10-fg2); text-decoration: none; }
    .d10-head-row { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 8px 24px; }
    .d10-head-text { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 320px; }
    .d10-eyebrow { font-size: 13px; letter-spacing: .08em; text-transform: uppercase; color: var(--d10-accent); }
    .d10-h1 { margin: 0; font: 600 28px/1.2 Orbitron, Inter, system-ui, sans-serif; letter-spacing: .04em; color: var(--d10-fg0); }
    .d10-sub { color: var(--d10-fg2); max-width: 68ch; }
    .d10-aside { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .d10-tag { display: inline-flex; align-items: center; min-height: 24px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--d10-warn); color: var(--d10-warn); font-size: 13px; font-weight: 600; }
    .d10-link { color: var(--d10-accent); text-decoration: none; font-size: 13px; }
    .d10-link:hover { text-decoration: underline; }
    .d10-card { background: var(--d10-panel); border: 1px solid var(--d10-line); border-radius: 8px; padding: 16px 20px; min-width: 0; }
    .d10-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .d10-label { font-size: 13px; color: var(--d10-fg2); }
    .d10-chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .d10-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .d10-chip { display: inline-flex; align-items: center; min-height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--d10-line); background: transparent; color: var(--d10-fg1); font: inherit; font-size: 13px; cursor: pointer; }
    .d10-chip:hover { border-color: var(--d10-accent); }
    .d10-chip[aria-pressed="true"] { background: rgba(82, 193, 230, .16); border-color: var(--d10-accent); color: var(--d10-fg0); }
    .d10-chip-static { cursor: default; opacity: .75; }
    .d10-chip-static:hover { border-color: var(--d10-line); }
    .d10-input { display: inline-flex; align-items: center; min-height: 36px; padding: 0 12px; border-radius: 4px; border: 1px solid var(--d10-line); background: rgba(12, 28, 40, .8); color: var(--d10-fg0); font-size: 14px; min-width: 0; }
    .d10-input-sm { width: 120px; }
    .d10-search { width: 100%; max-width: 360px; }
    .d10-search::before { content: "⌕"; margin-right: 8px; color: var(--d10-fg2); }
    .d10-ph { color: var(--d10-fg2); }
    .d10-unit { font-size: 13px; color: var(--d10-fg2); }
    .d10-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0; border: 0; background: none; color: var(--d10-fg1); font: inherit; font-size: 14px; cursor: pointer; }
    .d10-switch-box { width: 18px; height: 18px; border-radius: 2px; border: 1px solid var(--d10-fg2); display: inline-flex; align-items: center; justify-content: center; }
    .d10-switch[aria-checked="true"] .d10-switch-box { background: var(--d10-accent); border-color: var(--d10-accent); }
    .d10-switch[aria-checked="true"] .d10-switch-box::after { content: "✓"; color: #0b1b27; font-size: 13px; font-weight: 700; }
    .d10-note { font-size: 13px; color: var(--d10-fg2); border-left: 2px solid var(--d10-warn); padding-left: 8px; max-width: 110ch; }
    .d10-count, .d10-attr, .d10-hint { font-size: 13px; color: var(--d10-fg2); }
    .d10-attr { margin-top: 4px; }
    .d10-price { color: var(--d10-fg0); font-weight: 600; }
    .d10-app small { font-size: 13px; color: var(--d10-fg2); font-weight: 400; }
    .d10-age, .d10-sys { font-size: 13px; color: var(--d10-fg2); }
    .d10-place { color: var(--d10-fg0); }
    .d10-stale { color: var(--d10-warn); }
    .d10-cap { display: inline-block; font-size: 13px; color: var(--d10-fg2); border-bottom: 1px dotted var(--d10-fg2); }
    .d10-near { font-size: 13px; color: var(--d10-fg1); white-space: nowrap; }
    .d10-jump { color: var(--d10-warn); }
    .d10-plus { color: var(--d10-accent); font-weight: 700; white-space: nowrap; }
    .d10-num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .d10-k { font-size: 13px; color: var(--d10-fg2); text-transform: uppercase; letter-spacing: .06em; }
    .d10-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .d10-btn { display: inline-flex; align-items: center; min-height: 32px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--d10-accent); background: transparent; color: var(--d10-accent); font: inherit; font-size: 13px; cursor: pointer; }
    .d10-btn:hover { background: rgba(82, 193, 230, .12); }
    .d10-primary { display: inline-flex; align-items: center; min-height: 40px; padding: 0 20px; border-radius: 4px; border: 0; background: var(--d10-accent); color: #0b1b27; font: inherit; font-weight: 700; cursor: pointer; }
    .d10-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
    .d10-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
    .d10-empty-title { color: var(--d10-fg0); font-weight: 600; font-size: 16px; }
    .d10-detail { background: var(--d10-panel-2); border: 1px solid var(--d10-accent); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 12px; text-align: left; white-space: normal; }
    .d10-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .d10-detail-title { color: var(--d10-fg0); font-weight: 600; font-size: 16px; }
    .d10-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .d10-detail-box { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .d10-detail-wide { grid-column: 1 / -1; border-top: 1px solid var(--d10-line); padding-top: 12px; }
    .d10-warnline { font-size: 13px; color: var(--d10-warn); }
    .d10-check { font-size: 13px; }

    /* Design 1 · Rangliste: one table, a row per pair */
    .d101-inputs { display: flex; flex-direction: column; gap: 12px; }
    .d101-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px 24px; }
    .d101-filterrow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding-top: 8px; border-top: 1px solid var(--d10-line); }
    .d101-sortnote { font-size: 13px; color: var(--d10-fg2); margin-left: auto; }
    .d101-result { display: flex; flex-direction: column; gap: 8px; padding: 12px 8px; }
    .d101-result .d10-count, .d101-result .d10-attr { padding: 0 12px; }
    .d101-scroll { overflow-x: auto; max-width: 100%; }
    .d101-tbl { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    .d101-tbl th, .d101-tbl td { padding: 8px 10px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--d10-line); }
    .d101-tbl thead th { white-space: nowrap; padding-top: 4px; padding-bottom: 4px; }
    .d101-tbl thead .d10-num, .d101-tbl td.d10-num { text-align: right; }
    .d101-tbl tbody th { color: var(--d10-fg0); font-weight: 600; min-width: 120px; }
    .d101-sort { min-height: 32px; padding: 0 4px; border: 0; background: none; color: var(--d10-fg2); font: inherit; font-size: 13px; text-transform: uppercase; letter-spacing: .06em; cursor: pointer; }
    .d101-sort:hover, .d101-on { color: var(--d10-fg0); }
    .d101-on span { color: var(--d10-accent); }
    .d101-gocell { width: 40px; }
    .d101-go { width: 32px; height: 32px; border-radius: 4px; border: 1px solid var(--d10-accent); background: transparent; color: var(--d10-accent); font: inherit; font-size: 16px; cursor: pointer; }
    .d101-row-open > * { background: rgba(82, 193, 230, .08); }
    .d101-detailrow > td { padding: 8px 4px 16px; }

    /* Design 2 · Routenkarten: a card per pair, the first three large */
    .d102-ask { display: flex; flex-direction: column; gap: 12px; }
    .d102-say { font-size: 20px; line-height: 1.6; color: var(--d10-fg0); }
    .d102-slot { display: inline-block; padding: 0 10px; border-radius: 4px; background: rgba(82, 193, 230, .14); border-bottom: 2px solid var(--d10-accent); color: var(--d10-fg0); font-weight: 600; }
    .d102-slot-empty { background: transparent; border-bottom: 2px dashed var(--d10-fg2); color: var(--d10-fg2); font-weight: 400; }
    .d102-pick { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 24px; }
    .d102-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .d102-result { display: flex; flex-direction: column; gap: 12px; }
    .d102-dim { opacity: .55; }
    .d102-top { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
    .d102-card { display: flex; flex-direction: column; gap: 6px; background: var(--d10-panel); border: 1px solid var(--d10-line); border-radius: 8px; padding: 16px; min-width: 0; }
    .d102-card:first-child { border-color: var(--d10-accent); }
    .d102-card-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .d102-rank { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 999px; background: var(--d10-panel-2); color: var(--d10-fg0); font-size: 13px; font-weight: 700; flex: none; }
    .d102-ware { margin: 0; font-size: 16px; color: var(--d10-fg0); flex: 1 1 auto; }
    .d102-sentence-line { color: var(--d10-fg1); }
    .d102-figure { margin: 4px 0; }
    .d102-figure .d10-plus { font-size: 28px; }
    .d102-line { font-size: 13px; color: var(--d10-fg2); }
    .d102-check { font-size: 13px; color: var(--d10-fg2); display: flex; gap: 12px; flex-wrap: wrap; }
    .d102-open { align-self: flex-start; margin-top: 4px; }
    .d102-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .d102-row { display: flex; align-items: flex-start; gap: 12px; background: var(--d10-panel); border: 1px solid var(--d10-line); border-radius: 8px; padding: 10px 16px; }
    .d102-row-main { flex: 1 1 auto; min-width: 0; color: var(--d10-fg1); }
    .d102-row-fig { font-size: 16px; }

    /* Design 3 · Ab hier: start place first, then commodity, then destination */
    .d103-where { display: flex; flex-direction: column; gap: 12px; }
    .d103-step { display: flex; align-items: center; gap: 8px; color: var(--d10-fg0); font-weight: 600; font-size: 16px; }
    .d103-n { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 999px; border: 1px solid var(--d10-accent); color: var(--d10-accent); font-size: 13px; flex: none; }
    .d103-placeline { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
    .d103-bigsearch { max-width: 520px; min-height: 48px; font-size: 18px; }
    .d103-small { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 24px; padding-top: 8px; border-top: 1px solid var(--d10-line); }
    .d103-cols { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 16px; align-items: start; }
    .d103-goods, .d103-dest { display: flex; flex-direction: column; gap: 10px; }
    .d103-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .d103-good { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; border-radius: 4px; border: 1px solid var(--d10-line); background: transparent; color: var(--d10-fg1); font: inherit; text-align: left; cursor: pointer; }
    .d103-good[aria-pressed="true"] { border-color: var(--d10-accent); background: rgba(82, 193, 230, .12); }
    .d103-good-main { display: flex; flex-direction: column; min-width: 0; }
    .d103-good-main b { color: var(--d10-fg0); }
    .d103-good-fig { display: flex; flex-direction: column; align-items: flex-end; flex: none; white-space: nowrap; }
    .d103-destrow { display: flex; align-items: flex-start; gap: 12px; padding: 10px 12px; border-radius: 4px; border: 1px solid var(--d10-line); }
    .d103-destrow b { color: var(--d10-fg0); }
    .d103-open { border-color: var(--d10-accent); background: rgba(82, 193, 230, .08); }
    .d103-rank { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 999px; background: var(--d10-panel-2); color: var(--d10-fg0); font-size: 13px; font-weight: 700; flex: none; }
    .d103-dest-main { flex: 1 1 auto; min-width: 0; }
    .d103-fig { font-size: 16px; }
    .d103-go { width: 32px; height: 32px; border-radius: 4px; border: 1px solid var(--d10-accent); background: transparent; color: var(--d10-accent); font: inherit; font-size: 16px; cursor: pointer; flex: none; }

    /* Phone width (device frame): design 1 stacks every row into a block; designs 2 and 3 go to one column. */
    @container device (max-width: 700px) {
      .d10-app { padding: 16px 12px 40px; }
      .d10-h1 { font-size: 22px; }
      .d10-card { padding: 12px; }
      .d10-search, .d103-bigsearch { max-width: none; }
      .d10-detail-grid { grid-template-columns: minmax(0, 1fr); }
      .d101-fields, .d102-pick, .d102-top, .d103-cols { grid-template-columns: minmax(0, 1fr); }
      .d101-sortnote { margin-left: 0; }
      .d101-tbl thead { display: none; }
      .d101-tbl, .d101-tbl tbody { display: block; }
      .d101-tbl tr { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 4px 12px; padding: 12px 8px; border-bottom: 1px solid var(--d10-line); }
      .d101-tbl tr > * { display: block; padding: 0; border-bottom: 0; text-align: left; }
      .d101-tbl tbody th { grid-column: 1 / -1; font-size: 16px; }
      .d101-tbl td[data-l]::before { content: attr(data-l); display: block; font-size: 13px; color: var(--d10-fg2); }
      .d101-tbl td.d10-num { text-align: left; }
      .d101-gocell { grid-column: 1 / -1; width: auto; }
      .d101-gocell:empty { display: none; }
      .d101-tbl tr.d101-detailrow { display: block; }
      .d102-say { font-size: 17px; }
      .d102-row { flex-wrap: wrap; }
    }
  </style>`;

// ---------- analysis view ----------
const hidden5 = (id) => `<input type="hidden" name="dm-${id}-none" value="">
      <input type="hidden" name="dm-${id}-hes" value="">
      <input type="hidden" name="dm-${id}-touched" value="">
      <input type="hidden" name="dm-${id}-issue" value="">
      <input type="hidden" name="dm-${id}-epic" value="">`;

const ANALYSIS = `
  <section data-view="r10-analyse" data-view-kind="analysis" data-analysis="full" data-nav-label="Fragen zum Prototyp" hidden>
    <section id="r10-briefing" data-analysis-briefing data-nav-label="Briefing">
      <p data-briefing-what>Der Routenfinder als Klick-Prototyp: Du wählst Schiff, Startort und Budget und siehst, welche Kauf- und Verkaufspaare sich lohnen. Drei Entwürfe zeigen dieselben Beispielwerte, fünf Fragen klären, was für alle drei gilt.</p>
      <p data-briefing-why>Deine Antworten und deine Notizen zu den Entwürfen legen fest, in welcher Form „Diese Etappe umsetzen“ den Routenfinder baut.</p>
      <div data-briefing-potential data-viz="kpi"
           data-viz-spec='{"value":"≈ 2–3","unit":"Sessions","label":"Bau des Routenfinders, gleich groß für alle drei Entwürfe"}'>≈ 2–3 Sessions</div>

      <div class="d10-a-box">
        <p><strong>Stand der Etappe:</strong> Alles andere aus Runde 9 ist auf dem Arbeitszweig gebaut und noch nicht ausgeliefert; ausgeliefert wird einmal, ganz am Ende des Concepts.</p>
        <ul>
          <li>Warenpreise als Werkzeugseite im Codex (/codex/commodities)</li>
          <li>Eine Seite je Shop oder Terminal (/codex/shops/…), verlinkt von den Warenpreisen und von der Kaufliste eines Items</li>
          <li>Wertefilter wie „Schaden mindestens“ und „Masse höchstens“ auf den FPS-Listen des Codex</li>
          <li>Der Schalter „Nur aus meinem Lager baubar“ in der Blaupausen-Auswahl des Lagers und im Nachschub auf Planen</li>
          <li>Eine Codex-Seite je Raffinerie-Material (Wert, beste Raffinerie, Blaupausen, die es brauchen; keine Fundorte)</li>
        </ul>
        <p>Nach deinen Antworten nicht gebaut: eigene Preis-Meldungen und eine öffentliche Schnittstelle. Der Etappenbericht mit Bildern, Tests und Befunden folgt, sobald der Routenfinder entschieden ist.</p>
      </div>

      <div class="d10-a-box">
        <p><strong>Fest steht:</strong></p>
        <ul>
          <li>Preise kommen von UEX über unseren eigenen Proxy und tragen immer ihr Alter; kein Schlüssel erreicht den Browser.</li>
          <li>Keine Flugzeit und kein Gewinn je Stunde, solange die App keine echten Entfernungen kennt.</li>
          <li>Bestand und Nachfrage erscheinen nur, wo UEX-Meldungen sie enthalten.</li>
          <li>Keine Texte, Namen, Layouts oder Marken von StarHead; die Schiffs-Detailseite bleibt unberührt; ausgeliefert wird nichts vor deinem Review.</li>
        </ul>
        <p>Alle drei Entwürfe kosten denselben Bau (≈ 2–3 Sessions). „Ab hier“ fragt für die Ziele je gewählter Ware einmal mehr bei der Preisquelle nach.</p>
      </div>

      <div class="d10-a-box d10-a-accent">
        <p><strong>Was „Diese Etappe umsetzen“ baut:</strong> den Routenfinder in der Form deiner Antworten hier und deiner Notizen zu den Entwürfen, dazu Tests, die Handy-Ansicht, deutsche und englische Texte und eine Fehleranzeige mit „Erneut versuchen“, falls die Preisquelle nicht antwortet. Ob gebaut wird, fragt diese Runde nicht.</p>
      </div>

      <a data-briefing-topic="r10-t-form" data-share="100">Form des Routenfinders</a>
      <p data-briefing-duration>≈ 4 min</p>
      <div data-alevel="1" data-title="Briefing">
        <div data-slot="short"><div data-viz="kpi" data-viz-spec='{"value":"5","unit":"Fragen","label":"zur Form des Routenfinders, gleich für alle drei Entwürfe"}'></div></div>
        <div data-slot="long">
          <div data-viz="bars" data-viz-spec='{"items":[{"label":"Routenfinder, nur Hinweg","value":2.5},{"label":"mit Rückfracht ab dem Ziel","value":3.5}],"unit":"Sessions"}'></div>
          <p>Der Prototyp rechnet mit Beispielwerten: Ladung, Einsatz, Gewinn je Flug, Marge und eine grobe Nähe. Fünf Fragen in einem Themenfeld legen fest, wo die Seite steht, wie die Liste sortiert und was sie über den Weg sagt.</p>
        </div>
      </div>
    </section>

    <!-- ============ Themenfeld · Form des Routenfinders ============ -->
    <section id="r10-t-form" data-topic data-nav-label="Form des Routenfinders">
      <div data-alevel="2" data-title="Form des Routenfinders">
        <div data-slot="short"><p>Wo der Routenfinder steht, wonach er sortiert, wie er mit alten Preisen umgeht und was er über den Weg sagt.</p></div>
        <div data-slot="long">
          <div data-viz="flow" data-viz-spec='{"steps":[{"label":"Schiff, Startort, Budget","value":"Frachtraum in SCU, ein Ort oder egal, aUEC"},{"label":"Rechnung","value":"Ladung = kleinster Wert aus Frachtraum, Budget ÷ Kaufpreis, Bestand, Nachfrage"},{"label":"Liste","value":"Gewinn je Flug, Marge, Preisalter und grobe Nähe je Paar"}]}'></div>
          <p>Fünf Fragen, deren Antwort für jeden der drei Entwürfe gleich gilt.</p>
        </div>
      </div>

      <section id="r10-d-place" data-nav-label="Ort der Seite" data-decision="r10-d-place" data-decision-mode="single"
               data-label="Ort der Seite" data-rec="codex"
               data-rec-why="Der Routenfinder ist ein Nachschlagewerkzeug auf öffentlichen Preisen, die Warenpreise stehen nach deiner Antwort aus Runde 9 im Codex, und er braucht keine eigenen HQ-Daten."
               data-applies-to="Codex (neue Werkzeugseite) oder HQ · Planen" data-finding="f-r10-place">
        <p data-applies>Gilt für: Codex (neue Werkzeugseite) oder HQ · Planen</p>
        <p data-situation>Wer eine Fracht sucht, schlägt die Preise im Codex nach. Der Routenfinder rechnet mit denselben öffentlichen Preisen; aus deinem Hangar braucht er nur den Frachtraum, und den kannst du auch von Hand tippen.</p>
        <h3 data-question>Wo steht der Routenfinder in der App?</h3>
        <p data-stakes>Ob du ihn neben den Warenpreisen findest oder neben deinen Runs.</p>
        <div data-options>
          <label data-opt="codex" data-recommended>
            <input type="radio" name="dm-r10-d-place" value="codex" checked>
            <span data-opt-label>Als Werkzeugseite im Codex (/codex/trade-routes)</span>
            <span data-opt-consequence>Steht neben den Warenpreisen, verlinkt von ihnen und von der Codex-Startseite. Dein Schiff kommt aus dem Hangar, ohne Schiff tippst du die SCU. Gleicher Bau.</span>
          </label>
          <label data-opt="plan">
            <input type="radio" name="dm-r10-d-place" value="plan">
            <span data-opt-label>Unter HQ · Planen</span>
            <span data-opt-consequence>Näher an deinen Schiffen und Runs, gleicher Bau. Planen dreht sich aber um deine Wunschliste und deine Runs; wer nur eine Fracht sucht, muss dafür ins HQ, und die Warenpreise liegen im Codex.</span>
          </label>
        </div>
        <textarea data-comment="r10-d-place-note" placeholder="Notiz (optional)"></textarea>
        ${hidden5('r10-d-place')}
        <div data-alevel="3" data-title="Ort der Seite">
          <div data-slot="short"><p>Gleiche Preisquelle wie die Warenpreise im Codex; vom HQ zählt nur der Frachtraum.</p></div>
          <div data-slot="long">
            <div class="d10-a-viz" data-viz="table" role="group" aria-label="Was der Routenfinder von wo braucht"
                 data-viz-spec='{"text":"Preise kommen aus dem Codex-Umfeld, aus dem HQ nur der Frachtraum deiner Schiffe."}'>
              <table class="d10-a-tbl"><tbody>
                <tr><th scope="row">Preise</th><td>UEX über unseren Proxy, dieselben wie auf /codex/commodities</td></tr>
                <tr><th scope="row">Frachtraum</th><td>Aus deinem Hangar, oder von Hand getippt</td></tr>
                <tr><th scope="row">Orte</th><td>Die Ortssuche, die die App schon hat</td></tr>
                <tr><th scope="row">Eigene Runs</th><td>Nicht nötig</td></tr>
              </tbody></table>
            </div>
          </div>
          <div data-example>
            <pre>Codex › Warenpreise           /codex/commodities    gebaut (Runde 9)
Codex › Handelsrouten         /codex/trade-routes   verlinkt von Warenpreise und Codex-Start
HQ › Planen › Handelsrouten   /hq/plan/…            die andere Antwort</pre>
          </div>
        </div>
      </section>

      <section id="r10-d-sort" data-nav-label="Erste Sortierung" data-decision="r10-d-sort" data-decision-mode="single"
               data-label="Erste Sortierung" data-rec="run"
               data-rec-why="Es ist die Zahl, für die es die drei Eingaben gibt: was ein Flug mit deinem Schiff und deinem Budget einbringt."
               data-applies-to="die Liste des Routenfinders, in jedem Entwurf" data-finding="f-r10-sort">
        <p data-applies>Gilt für: die Liste des Routenfinders, in jedem Entwurf</p>
        <p data-situation>Je nach Sortierung steht ein anderes Paar oben: Mit nur frischen Preisen bringt Agricium am meisten pro Flug (60.000 aUEC), Laranite die höchste Marge (21 %), Diamond am meisten pro SCU (900 aUEC).</p>
        <h3 data-question>Wonach sortiert die Liste, wenn du sie öffnest?</h3>
        <p data-stakes>Welches Paar du zuerst siehst, ohne etwas umzustellen.</p>
        <div data-options>
          <label data-opt="run" data-recommended>
            <input type="radio" name="dm-r10-d-sort" value="run" checked>
            <span data-opt-label>Gewinn je Flug</span>
            <span data-opt-consequence>Oben steht, was ein Flug mit deinem Schiff und Budget einbringt. Marge und Gewinn je SCU bleiben als Sortierung wählbar.</span>
          </label>
          <label data-opt="margin">
            <input type="radio" name="dm-r10-d-sort" value="margin">
            <span data-opt-label>Marge in %</span>
            <span data-opt-consequence>Bevorzugt kleine, teure Ladungen: Ein Paar mit 21 % und 42.000 aUEC steht vor einem mit 20 % und 60.000 aUEC.</span>
          </label>
          <label data-opt="scu">
            <input type="radio" name="dm-r10-d-sort" value="scu">
            <span data-opt-label>Gewinn je SCU</span>
            <span data-opt-consequence>Bevorzugt kleine Schiffe: Die Preisdifferenz je SCU zählt, nicht wie viel dein Frachtraum fasst.</span>
          </label>
        </div>
        <textarea data-comment="r10-d-sort-note" placeholder="Notiz (optional)"></textarea>
        ${hidden5('r10-d-sort')}
        <div data-alevel="3" data-title="Erste Sortierung">
          <div data-slot="short"><p>Drei Sortierungen, drei verschiedene Paare oben.</p></div>
          <div data-slot="long">
            <div class="d10-a-viz" data-viz="table" role="group" aria-label="Welches Paar oben steht, je Sortierung"
                 data-viz-spec='{"text":"Freelancer MAX ab Area 18, 400.000 aUEC, nur frische Preise: drei Sortierungen, drei Paare oben."}'>
              <table class="d10-a-tbl"><thead><tr><th scope="col">Sortiert nach</th><th scope="col">Oben steht</th><th scope="col">Je Flug</th></tr></thead><tbody>
                <tr><th scope="row">Gewinn je Flug</th><td>Agricium, 120 SCU</td><td>60.000 aUEC</td></tr>
                <tr><th scope="row">Marge</th><td>Laranite, 21 %, 70 SCU</td><td>42.000 aUEC</td></tr>
                <tr><th scope="row">Gewinn je SCU</th><td>Diamond, 900 aUEC, 57 SCU</td><td>51.300 aUEC</td></tr>
              </tbody></table>
            </div>
          </div>
          <div data-example>
            <pre>Beispielwerte · Freelancer MAX (120 SCU) · ab Area 18 · 400.000 aUEC · nur frische Preise
  Agricium   ArcCorp Mining Area 045 → Lorville       120 SCU  +60.000  20 %   500 je SCU
  Diamond    Baijini Point → New Babbage               57 SCU  +51.300  13 %   900 je SCU
  Beryl      Shubin Mining SAL-2 → Area 18            120 SCU  +48.000  15 %   400 je SCU
  Laranite   ArcCorp Mining Area 056 → Baijini Point   70 SCU  +42.000  21 %   600 je SCU</pre>
          </div>
        </div>
      </section>

      <section id="r10-d-stale" data-nav-label="Alte Preise" data-decision="r10-d-stale" data-decision-mode="single"
               data-label="Alte Preise" data-rec="show"
               data-rec-why="Für manche Terminals meldet UEX selten Preise. Blendet die Liste alte Preise von Anfang an aus, bleibt sie in kleinen Systemen fast leer."
               data-applies-to="die Liste des Routenfinders, in jedem Entwurf" data-finding="f-r10-stale">
        <p data-applies>Gilt für: die Liste des Routenfinders, in jedem Entwurf</p>
        <p data-situation>Wo UEX selten Meldungen bekommt, ist fast jeder Preis älter als 72 Stunden; ohne sie bleibt dort kaum ein Paar übrig. Im Beispiel trägt das beste Paar einen fünf Tage alten Verkaufspreis.</p>
        <h3 data-question>Zeigt die Liste Paare mit alten Preisen von Anfang an?</h3>
        <p data-stakes>Ob die Liste in dünn gemeldeten Gegenden leer wirkt oder alte Preise zeigt.</p>
        <div data-options>
          <label data-opt="show" data-recommended>
            <input type="radio" name="dm-r10-d-stale" value="show" checked>
            <span data-opt-label>Zeigen und markieren, „Nur frische Preise“ als Schalter (aus)</span>
            <span data-opt-consequence>Du siehst jedes Paar; ein alter Preis trägt „alt“ und sein Alter, der Schalter blendet solche Paare aus. Gleicher Bau.</span>
          </label>
          <label data-opt="hide">
            <input type="radio" name="dm-r10-d-stale" value="hide">
            <span data-opt-label>Ausblenden, mit einem Schalter zum Einblenden</span>
            <span data-opt-consequence>Oben stehen nur frische Preise. In Pyro und an kleinen Außenposten ist die Liste dann oft leer, bis du den Schalter umlegst.</span>
          </label>
        </div>
        <textarea data-comment="r10-d-stale-note" placeholder="Notiz (optional)"></textarea>
        ${hidden5('r10-d-stale')}
        <div data-alevel="3" data-title="Alte Preise">
          <div data-slot="short"><p>Mit dem Schalter fällt im Beispiel das beste Paar weg.</p></div>
          <div data-slot="long">
            <div data-viz="bars" data-viz-spec='{"items":[{"label":"alle Paare ab Area 18","value":23},{"label":"nur frische Preise","value":19}],"unit":"Paare (Beispielwerte)"}'></div>
          </div>
          <div data-example>
            <pre>Beispielwerte · Freelancer MAX · ab Area 18 · 400.000 aUEC
  alle Preise         1  Medical Supplies  Area 18 → Orison     +84.000  Verkaufspreis vor 5 Tagen (alt)
                      2  Agricium          … → Lorville         +60.000
  nur frische Preise  1  Agricium          … → Lorville         +60.000
                      Medical Supplies → Orison fällt weg; 4 Paare mit altem Preis ausgeblendet</pre>
          </div>
        </div>
      </section>

      <section id="r10-d-near" data-nav-label="Nähe" data-decision="r10-d-near" data-decision-mode="single"
               data-label="Nähe statt Flugzeit" data-rec="show"
               data-rec-why="Ehrlich und aus dem Schema der App rechenbar: Ein Paar mit Sprung in ein anderes System fällt sofort auf."
               data-applies-to="die Liste des Routenfinders, in jedem Entwurf" data-finding="f-r10-near">
        <p data-applies>Gilt für: die Liste des Routenfinders, in jedem Entwurf</p>
        <p data-situation>Ob ein Paar einen Sprung nach Pyro verlangt, siehst du an Preisen nicht. Flugzeiten kennt die App keine, wohl aber die Reihenfolge der Planeten und Orte; daraus folgt eine grobe Nähe in vier Stufen.</p>
        <h3 data-question>Zeigt der Routenfinder die grobe Nähe, solange echte Flugzeiten fehlen?</h3>
        <p data-stakes>Ob du kurze Wege erkennst oder jede Strecke selbst einschätzt.</p>
        <div data-options>
          <label data-opt="show" data-recommended>
            <input type="radio" name="dm-r10-d-near" value="show" checked>
            <span data-opt-label>Nähe je Paar zeigen, dazu der Filter „nur im selben System“</span>
            <span data-opt-consequence>Selber Ort, selbes Planetensystem, selbes Sternsystem oder Sprung, je Paar. Keine Minuten, kein Gewinn je Stunde. Gleicher Bau.</span>
          </label>
          <label data-opt="none">
            <input type="radio" name="dm-r10-d-near" value="none">
            <span data-opt-label>Nichts zur Entfernung zeigen, bis Flugzeiten da sind</span>
            <span data-opt-consequence>Etwas weniger Bau. Wie weit ein Paar liegt und ob ein Sprung nötig ist, schätzt du selbst.</span>
          </label>
        </div>
        <textarea data-comment="r10-d-near-note" placeholder="Notiz (optional)"></textarea>
        ${hidden5('r10-d-near')}
        <div data-alevel="3" data-title="Nähe statt Flugzeit">
          <div data-slot="short"><p>Vier grobe Stufen statt Minuten.</p></div>
          <div data-slot="long">
            <div data-viz="flow" data-viz-spec='{"steps":[{"label":"selber Ort","value":"kaufen und verkaufen in Area 18"},{"label":"selbes Planetensystem","value":"Area 18 → Baijini Point"},{"label":"selbes Sternsystem","value":"Area 18 → Orison"},{"label":"Sprung nötig","value":"Checkmate (Pyro) → Area 18"}]}'></div>
          </div>
          <div data-example>
            <pre>Beispielwerte · Startort egal · Freelancer MAX · 400.000 aUEC
  Medical Supplies  Area 18 → Orison           +84.000  selbes Sternsystem
  Gold              Checkmate → Area 18        +72.000  Sprung nötig
  Beryl             Shubin Mining SAL-2 → Area 18  +48.000  selbes Planetensystem
Was fehlt: Minuten je Strecke, daher auch kein Gewinn je Stunde.</pre>
          </div>
        </div>
      </section>

      <section id="r10-d-return" data-nav-label="Rückfracht" data-decision="r10-d-return" data-decision-mode="single"
               data-label="Rückfracht" data-rec="oneway"
               data-rec-why="Halber Bau für den ersten Schritt, und die Liste bleibt lesbar. Eine Rückfracht findest du auch, indem du das Ziel als neuen Startort wählst."
               data-applies-to="die Liste des Routenfinders, in jedem Entwurf" data-finding="f-r10-return">
        <p data-applies>Gilt für: die Liste des Routenfinders, in jedem Entwurf</p>
        <p data-situation>Wer nach dem Verkauf leer zurückfliegt, nutzt den halben Weg nicht. Eine Rückfracht ab dem Ziel wäre je Paar eine zweite sortierte Liste und kostet rund eine Session mehr.</p>
        <h3 data-question>Schlägt die erste Version auch eine Rückfracht vor?</h3>
        <p data-stakes>Ob die Liste einen Weg zeigt oder Hin- und Rückweg.</p>
        <div data-options>
          <label data-opt="oneway" data-recommended>
            <input type="radio" name="dm-r10-d-return" value="oneway" checked>
            <span data-opt-label>Nur der Hinweg: kaufen in A, verkaufen in B</span>
            <span data-opt-consequence>≈ 2–3 Sessions, die Liste bleibt lesbar. Für den Rückweg wählst du B als neuen Startort.</span>
          </label>
          <label data-opt="return">
            <input type="radio" name="dm-r10-d-return" value="return">
            <span data-opt-label>Zu jedem Paar eine Rückfracht ab B vorschlagen</span>
            <span data-opt-consequence>Rund eine Session mehr. Jedes Paar bekommt eine zweite Liste ab dem Ziel; die Seite wird länger und schwerer zu überblicken.</span>
          </label>
        </div>
        <textarea data-comment="r10-d-return-note" placeholder="Notiz (optional)"></textarea>
        ${hidden5('r10-d-return')}
        <div data-alevel="3" data-title="Rückfracht">
          <div data-slot="short"><p>Die Rückfracht verdoppelt die Listen und kostet eine Session mehr.</p></div>
          <div data-slot="long">
            <div data-viz="bars" data-viz-spec='{"items":[{"label":"nur Hinweg","value":2.5},{"label":"mit Rückfracht","value":3.5}],"unit":"Sessions"}'></div>
          </div>
          <div data-example>
            <pre>Beispielwerte · Freelancer MAX · ab Area 18 · 400.000 aUEC
Nur Hinweg
  1  Agricium  ArcCorp Mining Area 045 → Lorville   +60.000
Mit Rückfracht
  1  Agricium  ArcCorp Mining Area 045 → Lorville   +60.000
       zurück ab Lorville: 1 … 2 … 3 …   (eine zweite Liste je Paar)</pre>
          </div>
        </div>
      </section>
    </section>
  </section>`;

const ASTYLE = `
  <style>
    .d10-a-box { order: 4; align-self: stretch; box-sizing: border-box; width: 100%; max-width: 640px; margin: 16px auto 0; padding: 12px 16px; border-radius: 8px; background: rgba(255, 255, 255, .04); text-align: left; font-size: 14px; line-height: 1.5; }
    .d10-a-box p { margin: 0 0 4px; }
    .d10-a-box ul { margin: 4px 0 8px; padding-left: 20px; }
    .d10-a-box li { margin: 4px 0; }
    .d10-a-accent { border-left: 4px solid var(--accent-color); }
    .d10-a-viz { box-sizing: border-box; width: 100%; text-align: left; }
    .d10-a-tbl { width: 100%; border-collapse: collapse; font-size: 13px; line-height: 1.4; color: var(--text-color); }
    .d10-a-tbl th, .d10-a-tbl td { padding: 8px 12px 8px 0; text-align: left; vertical-align: top; font-weight: 400; border-bottom: 1px solid var(--border-color); }
    .d10-a-tbl thead th { font-weight: 600; color: var(--text-secondary); }
    .d10-a-tbl tbody th { font-weight: 600; color: var(--text-secondary); width: 120px; }
    .d10-a-tbl tbody tr:last-child > * { border-bottom: 0; }
  </style>`;

// ---------- assemble ----------
const design = (n, id, label, motto, traits, icon, color, screenFn) => `
  <!-- ===== Design ${n} · ${label} ===== -->
  <section data-design="${id}" data-nav-label="${label}"${n === 1 ? ' data-design-active="true"' : ' hidden'}
           data-design-motto="${motto}"
           data-design-traits="${traits}"
           data-design-icon="${icon}" data-design-color="${color}">
${S.map(screenFn).join('\n')}
  </section>`;

const html = `<section data-iteration="10" data-iteration-template="design" data-stage="C" data-design-set="alternatives" data-viewports="desktop phone" data-viewport-default="desktop">
  <header class="iteration-intro">
    <h2>{{iteration.tab}} 10 · Starhead-Ideen: der Handelsrouten-Finder als Klick-Prototyp</h2>
    <p>Drei Entwürfe für dieselbe Seite: Du wählst Schiff, Startort und Budget und siehst die Liste der besten Kauf- und Verkaufspaare mit Beispielwerten. Fünf Fragen zur Form stehen unter „Fragen zum Prototyp“.</p>
  </header>
${STYLE}
${ASTYLE}
${design(1, 'r10-d1', 'Rangliste', 'Eine Tabelle, jedes Paar eine Zeile.', 'Tabelle mit 8 Spalten, sortierbare Köpfe, Filter darüber|Ladung mit dem Wort, das sie begrenzt, direkt in der Zeile|Am Handy wird jede Zeile ein gestapelter Block', 'list', '#7a8fd6', d1Screen)}
${design(2, 'r10-d2', 'Routenkarten', 'Karten: kaufen hier, verkaufen dort.', 'Eine Karte je Paar, die besten drei groß nebeneinander|Gewinn je Flug als große Zahl, Kauf → Verkauf als Satz|Eingabe als Satz „Ich fliege … ab … mit …“ plus Knopf', 'layers', '#c9a24b', d2Screen)}
${design(3, 'r10-d3', 'Ab hier', 'Zwei Spalten ab deinem Startort.', 'Startort-Suche groß oben, Schiff und Budget klein darunter|Links die Waren am Startort, je Ware der beste Gewinn|Rechts die Ziele der gewählten Ware, zwei Schritte statt einer Liste', 'compass', '#5fae7e', d3Screen)}
${ANALYSIS}
</section>
`;
fs.writeFileSync(OUT, html);
console.log('written', OUT, html.length);
