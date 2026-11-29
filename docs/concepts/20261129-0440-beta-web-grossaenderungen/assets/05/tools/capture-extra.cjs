#!/usr/bin/env node
/**
 * Round 5 extras, captured from the app as it is on main (not the prototype): the HQ's left-edge rail (desktop),
 * the HQ's phone page bar, and the news the app shows right now (headlines for the news banner).
 * Run from a worktree root on main's state with its dev server up:
 *
 *   npx ng serve --host 127.0.0.1 --port 4241
 *   node docs/concepts/<slug>/assets/05/tools/capture-extra.cjs <abs assets/05> [port]
 *
 * Writes snap/rail-desktop.html, snap/bar-phone.html (the element's markup), extra.css (every rule that reaches
 * one of them, media queries resolved for the viewport it was captured in), news.json and shots/*.png.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = process.cwd();
const OUT = path.resolve(process.argv[2] || '');
const PORT = process.argv[3] || '4241';
if (!process.argv[2]) { console.error('usage: capture-extra.cjs <abs assets/05> [port]'); process.exit(1); }
const { chromium } = require(path.join(root, 'node_modules', 'playwright'));
const testSession = require(path.join(root, 'scripts', 'playwright', 'test-session.cjs'));
const BASE = `http://127.0.0.1:${PORT}`;
for (const d of ['snap', 'shots']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

async function open(browser, phone) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => { try { localStorage.setItem('sc.beta', JSON.stringify({ shell: true })); } catch {} });
  const page = await context.newPage();
  let ok = false;
  for (let i = 0; i < 4 && !ok; i++) { try { await testSession({ page }); ok = true; } catch (e) { if (i === 3) throw e; await page.waitForTimeout(1500); } }
  return { context, page };
}

/** The element's markup and every CSS rule that reaches it or a descendant (pseudo states kept). */
function grab(sel) {
  const el = document.querySelector(sel);
  if (!el) return null;
  const nodes = [el, ...el.querySelectorAll('*')];
  const strip = (s) => s.replace(/::?[a-zA-Z-]+(\([^()]*\))?/g, (m) => (/^:(not|is|where|has)\(/.test(m) ? m : '')).trim();
  const css = [];
  const names = new Set();
  const walk = (rules, wraps) => {
    for (const r of rules) {
      if (r instanceof CSSMediaRule) { if (matchMedia(r.conditionText).matches) walk(r.cssRules, wraps); continue; }
      if (r instanceof CSSSupportsRule || (typeof CSSLayerBlockRule !== 'undefined' && r instanceof CSSLayerBlockRule)) { walk(r.cssRules, wraps); continue; }
      if (!(r instanceof CSSStyleRule)) continue;
      // component rules only (Angular's scoping attributes): the global sheet is already in assets/04/live.css
      const keep = r.selectorText.split(/,(?![^()]*\))/).map((s) => s.trim()).filter((s) => {
        if (!/\[_ng(host|content)-/.test(s)) return false;
        const bare = strip(s) || '*';
        try { return nodes.some((n) => n.matches(bare)); } catch { return false; }
      });
      if (!keep.length) continue;
      css.push(keep.join(', ') + ' { ' + r.style.cssText + ' }');
      for (const m of r.style.cssText.matchAll(/animation(?:-name)?:\s*([\w-]+)/g)) names.add(m[1]);
    }
  };
  const frames = [];
  const all = [];
  for (const s of document.styleSheets) { try { all.push(...s.cssRules); } catch {} }
  walk(all, '');
  for (const r of all) if (r instanceof CSSKeyframesRule && names.has(r.name)) frames.push(r.cssText);
  const rect = el.getBoundingClientRect();
  const first = el.firstElementChild && el.firstElementChild.getBoundingClientRect();
  return { html: el.outerHTML, css: css.concat(frames).join('\n'), rect: [rect.x, rect.y, rect.width, rect.height].map(Math.round), inner: first && [first.x, first.y, first.width, first.height].map(Math.round), display: getComputedStyle(el).display };
}

(async () => {
  const browser = await chromium.launch();
  const meta = {};
  let cssOut = '';

  // desktop: the rail
  {
    const { context, page } = await open(browser, false);
    await page.goto(BASE + '/hq', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('sc-hq-rail a', { timeout: 60000 });
    await page.waitForTimeout(6000);
    const rail = await page.evaluate(grab, 'sc-hq-rail');
    fs.writeFileSync(path.join(OUT, 'snap', 'rail-desktop.html'), rail.html);
    cssOut += '/* sc-hq-rail, captured at 1440 x 900 */\n' + rail.css + '\n';
    meta.rail = { rect: rail.rect, inner: rail.inner };
    await page.screenshot({ path: path.join(OUT, 'shots', 'live-hq-desktop.png') });
    // hover state for the reference shot
    await page.hover('sc-hq-rail a:nth-of-type(2)').catch(() => {});
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, 'shots', 'live-hq-desktop-rail-hover.png'), clip: { x: 0, y: 250, width: 320, height: 400 } });

    // news: what the app shows right now
    await page.goto(BASE + (process.env.LV_NEWS || '/verse'), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.news-page .stage:not(.skel)', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(5000);
    const news = await page.evaluate(() => {
      const t = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : '');
      const stage = document.querySelector('.news-page .stage:not(.skel)');
      const stream = [...document.querySelectorAll('.news-page .stream a')].filter((a) => t(a).length > 18).slice(0, 14).map((a) => {
        const row = a.closest('article, li') || a.parentElement;
        return { title: t(a).slice(0, 160), row: t(row).slice(0, 260), href: a.getAttribute('href'), rowClass: String(row.className).slice(0, 60) };
      });
      return {
        stage: stage && { channel: stage.getAttribute('data-channel'), overline: t(stage.querySelector('.overline')), title: t(stage.querySelector('.stage-link')), deck: t(stage.querySelector('.stage-deck')).slice(0, 240) },
        verdict: { label: t(document.querySelector('.verdict-label')), line: t(document.querySelector('.verdict-line')), basis: t(document.querySelector('.verdict-basis')) },
        stream,
      };
    });
    fs.writeFileSync(path.join(OUT, 'news.json'), JSON.stringify(news, null, 1));
    await page.screenshot({ path: path.join(OUT, 'shots', 'live-news-desktop.png') });
    meta.news = { stream: news.stream.length, stage: !!news.stage };
    await context.close();
  }

  // phone: the HQ's own page bar
  {
    const { context, page } = await open(browser, true);
    await page.goto(BASE + '/hq', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('sc-hq-page-bar', { state: 'attached', timeout: 60000 });
    await page.waitForTimeout(6000);
    const bar = await page.evaluate(grab, 'sc-hq-page-bar');
    fs.writeFileSync(path.join(OUT, 'snap', 'bar-phone.html'), bar.html);
    cssOut += '/* sc-hq-page-bar, captured at 390 x 844 */\n' + bar.css + '\n';
    meta.bar = { rect: bar.rect, inner: bar.inner, display: bar.display };
    await page.screenshot({ path: path.join(OUT, 'shots', 'live-hq-phone.png') });
    await context.close();
  }

  fs.writeFileSync(path.join(OUT, 'extra.css'), cssOut);
  fs.writeFileSync(path.join(OUT, 'extra-meta.json'), JSON.stringify(meta, null, 1));
  console.log(JSON.stringify(meta, null, 1), cssOut.length + ' bytes css');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
