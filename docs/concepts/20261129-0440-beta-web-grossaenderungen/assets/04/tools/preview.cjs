#!/usr/bin/env node
/**
 * See what round.tpl.html draws: renders every @live block on its own, with the design's live CSS scoped the way
 * the build scopes it, and writes one PNG per screen to assets/04/_preview/<design>-<n>-<desktop|phone>.png
 * (desktop 1440 x 900, phone frame 390 x 844). Open the PNGs to check the result against shots/*.png.
 *
 *   node assets/04/tools/preview.cjs <PLUGIN_ROOT> [<dir with node_modules/playwright>] [--only <design id>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { compose, liveStyle, R, SRC } = require('./compose.cjs'); // --round=05: template and _preview/ under assets/05
const PLUGIN = process.argv[2];
const PW = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : path.resolve(SRC, '..', '..', '..');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
if (!PLUGIN) { console.error('usage: preview.cjs <PLUGIN_ROOT> [playwright root] [--only <design id>]'); process.exit(1); }
const { chromium } = require(path.join(PW, 'node_modules', 'playwright'));
const OUT = path.join(R, '_preview');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const tpl = fs.readFileSync(path.join(R, 'round.tpl.html'), 'utf8');
// split the template into its designs
const marks = [...tpl.matchAll(/<section\b[^>]*\bdata-design="([\w-]+)"[^>]*>/g)];
if (!marks.length) { console.error('no <section data-design="…"> in round.tpl.html'); process.exit(1); }
const designs = marks.map((m, i) => ({ id: m[1], src: tpl.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : tpl.length) }));
const SRC_URL = 'file:///' + SRC.replace(/\\/g, '/') + '/';
const fixUrls = (s) => s.replace(/\{\{slug\}\}\//g, SRC_URL).replace(/url\((["']?)files\//g, 'url($1' + SRC_URL + 'assets/04/files/');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const report = [];
  for (const d of designs) {
    if (only && d.id !== only) continue;
    const problems = [];
    // same CSS as the composed round: every named file once, scoped under .mk-live (compose.cjs)
    const scoped = liveStyle(tpl, PLUGIN);
    const inline = [...d.src.matchAll(/<style(?![^>]*data-live-css)[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    const blocks = [...d.src.matchAll(/<!--@live shell="([\w-]+)"( phone)?-->[\s\S]*?<!--@\/live-->/g)];
    let k = 0;
    for (const b of blocks) {
      k++;
      const phone = !!b[2];
      const dom = fixUrls(compose(b[0], null, d.id).html);
      const size = phone ? 'width:406px;height:860px' : 'width:1440px;height:900px';
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#0d1117}section[data-screen]{display:block;position:relative;overflow:hidden}.lv-phone{margin:0!important}</style></head><body><div data-design="${d.id}"><style>${fixUrls(scoped.css)}\n${fixUrls(inline)}</style><section data-screen data-screen-fit="full" style="${size}">${dom}</section></div></body></html>`;
      const file = path.join(OUT, `${d.id}-${k}-${phone ? 'phone' : 'desktop'}.html`);
      fs.writeFileSync(file, html);
      const ctx = await browser.newContext({ viewport: phone ? { width: 406, height: 860 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 2 : 1 });
      const p = await ctx.newPage();
      const failed = [];
      p.on('requestfailed', (r) => failed.push(r.url().slice(-70)));
      await p.goto('file:///' + file.replace(/\\/g, '/'));
      await p.waitForTimeout(1200);
      const info = await p.evaluate(() => { const b = document.querySelector('.lv-body'); const small = [...document.querySelectorAll('.lv-root *')].filter((e) => e.children.length === 0 && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 13 && e.getClientRects().length).length; return { scrollHeight: b ? b.scrollHeight : 0, overflowX: b ? b.scrollWidth > b.clientWidth + 1 : false, textBelow13px: small }; });
      const png = file.replace(/\.html$/, '.png');
      await p.screenshot({ path: png });
      // a second shot of what lies below the fold
      if (info.scrollHeight > (phone ? 844 : 900) + 40) { await p.evaluate(() => { const b = document.querySelector('.lv-body'); b.scrollTop = b.scrollHeight; }); await p.waitForTimeout(300); await p.screenshot({ path: png.replace(/\.png$/, '-bottom.png') }); }
      report.push({ design: d.id, screen: k, shell: b[1], view: phone ? 'phone' : 'desktop', png: path.relative(process.cwd(), png), ...info, failedRequests: failed, problems });
      await ctx.close();
      if (!process.argv.includes("--keep")) fs.rmSync(file);
    }
  }
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
