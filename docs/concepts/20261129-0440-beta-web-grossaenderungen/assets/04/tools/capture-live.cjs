#!/usr/bin/env node
/**
 * Capture the live HQ pages for a Live-Treue concept round (run from the prototype worktree root, dev server up):
 *   node capture-live.cjs <abs path of docs/concepts/<name>/assets/04>
 * Writes: live.css (trimmed union of the rules the pages use, rewritten for the concept page),
 * snap/<route>-<viewport>.html (the rendered DOM), shots/<route>-<viewport>.png, files/* (fonts, images, canvas captures),
 * meta.json.
 *
 * CSS rewriting (the concept page shows a screen full-bleed on desktop and as a DOM clone inside
 * `.device-shell[data-device="phone"]` on a phone, so the window never changes):
 *  - html / body / :root            → .lv-root (the wrapper every screen carries)
 *  - viewport media (width, pointer …) evaluated at 1440x900 and 390x844:
 *      both → unconditional · phone only → `.device-shell[data-device="phone"] …` ·
 *      desktop only → `.lv-root:not(.device-shell *) …` · neither → dropped
 *  - vh/vw units → cqh/cqw (fall back to the window outside a container) · position: fixed → absolute
 *  - url(...) → files/<name> (downloaded)
 */
'use strict';
const path = require('path');
const fs = require('fs');
const root = process.cwd();
const { chromium } = require(path.join(root, 'node_modules', 'playwright'));
const testSession = require(path.join(root, 'scripts', 'playwright', 'test-session.cjs'));

const BASE = 'http://127.0.0.1:4240';
const OUT = process.argv[2];
if (!OUT) { console.error('need the assets/04 path'); process.exit(1); }
const REF = '{{slug}}/assets/04/files/';
const ROUTES = [['start', '/hq'], ['storage', '/hq/storage'], ['plan', '/hq/plan'], ['now', '/hq/now'], ['stats', '/hq/stats']];
const VPS = [['desktop', { width: 1440, height: 900 }, 1, false], ['phone', { width: 390, height: 844 }, 2, true]];
for (const d of ['snap', 'shots', 'files']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

/* ---------- in-page collectors ---------- */
function collectCss() {
  const splitSel = (list) => { const out = []; let depth = 0, buf = ''; for (const ch of list) { if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth--; if (ch === ',' && depth === 0) { out.push(buf); buf = ''; } else buf += ch; } if (buf.trim()) out.push(buf); return out; };
  const STATE = /:(hover|focus-visible|focus-within|focus|active|visited|disabled|enabled|checked|indeterminate|placeholder-shown|target|invalid|valid|required|optional|read-only|read-write|autofill|-webkit-autofill|open|popover-open|modal|fullscreen|default|any-link|link|user-invalid|user-valid)(?![\w-])/g;
  const matches = (sel) => splitSel(sel).some((part) => {
    const clean = part.replace(/::[\w-]+(\([^)]*\))?/g, '').replace(STATE, '').trim();
    if (!clean) return true;
    try { return !!document.querySelector(clean); } catch { return true; }
  });
  const media = {};
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  const flat = (rules, wrappers, prefix, out) => {
    [...rules].forEach((r, i) => {
      const p = prefix + i;
      const kind = r.constructor.name;
      if (kind === 'CSSStyleRule') {
        const nested = r.cssRules && r.cssRules.length;
        out.push({ p, w: wrappers, t: 'style', sel: r.selectorText, body: nested ? null : r.style.cssText, text: nested ? r.cssText : null, m: matches(r.selectorText) });
      } else if (kind === 'CSSMediaRule') {
        media[r.conditionText] = matchMedia(r.conditionText).matches;
        flat(r.cssRules, wrappers.concat([['media', r.conditionText]]), p + '/', out);
      } else if (kind === 'CSSSupportsRule') flat(r.cssRules, wrappers.concat([['supports', r.conditionText]]), p + '/', out);
      else if (kind === 'CSSContainerRule') flat(r.cssRules, wrappers.concat([['container', r.conditionText]]), p + '/', out);
      else if (kind === 'CSSLayerBlockRule') flat(r.cssRules, wrappers.concat([['layer', r.name]]), p + '/', out);
      else if (kind === 'CSSFontFaceRule') out.push({ p, w: wrappers, t: 'font', text: r.cssText, family: r.style.getPropertyValue('font-family').replace(/["']/g, ''), weight: r.style.getPropertyValue('font-weight'), range: r.style.getPropertyValue('unicode-range') });
      else if (kind === 'CSSKeyframesRule') out.push({ p, w: wrappers, t: 'keyframes', name: r.name, text: r.cssText });
      else if (kind === 'CSSImportRule' || kind === 'CSSNamespaceRule') { /* skipped */ }
      else out.push({ p, w: wrappers, t: 'other', text: r.cssText });
    });
  };
  const sheets = [];
  for (const s of document.styleSheets) {
    let rules; try { rules = s.cssRules; } catch { continue; }
    const out = []; flat(rules, [], '', out);
    const key = s.href ? 'L:' + new URL(s.href).pathname : 'S:' + hash([...rules].map((r) => r.cssText).join('\n'));
    sheets.push({ key, href: s.href || location.href, rules: out });
  }
  const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => ({ family: f.family.replace(/["']/g, ''), weight: f.weight, range: f.unicodeRange }));
  return { sheets, media, loaded };
}

function snapshotDom() {
  const attrs = (el) => Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]));
  const liveCanvas = [...document.body.querySelectorAll('canvas')];
  const canvases = liveCanvas.map((c, i) => { const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); c.setAttribute('data-lv-canvas', String(i)); return { i, x: r.x, y: r.y, w: r.width, h: r.height, cls: c.className, opacity: cs.opacity, position: cs.position, filter: cs.filter, show: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 4 && r.height > 4 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth }; });
  const b = document.body.cloneNode(true);
  const liveIn = document.body.querySelectorAll('input,textarea'); const cloneIn = b.querySelectorAll('input,textarea');
  liveIn.forEach((el, i) => { const c = cloneIn[i]; if (!c) return; if (el.tagName === 'TEXTAREA') c.textContent = el.value; else if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked) c.setAttribute('checked', ''); } else if (el.value) c.setAttribute('value', el.value); });
  b.querySelectorAll('script,style,link,noscript,iframe,template').forEach((n) => n.remove());
  const tw = document.createTreeWalker(b, NodeFilter.SHOW_COMMENT); const cs = []; while (tw.nextNode()) cs.push(tw.currentNode); cs.forEach((c) => c.remove());
  b.querySelectorAll('canvas').forEach((c) => { const img = document.createElement('img'); for (const a of c.attributes) if (a.name !== 'width' && a.name !== 'height') img.setAttribute(a.name, a.value); img.setAttribute('alt', ''); c.replaceWith(img); });
  const urls = [];
  b.querySelectorAll('img[src]:not([data-lv-canvas])').forEach((img) => { const raw = img.getAttribute('src'); if (/^data:/.test(raw)) return; const abs = new URL(raw, document.baseURI).href; urls.push(abs); img.setAttribute('src', 'LVURL(' + abs + ')'); img.removeAttribute('srcset'); });
  b.querySelectorAll('a[href]').forEach((a) => { a.setAttribute('data-lv-href', a.getAttribute('href')); a.removeAttribute('href'); a.setAttribute('role', 'link'); a.removeAttribute('target'); });
  b.querySelectorAll('form').forEach((f) => f.setAttribute('onsubmit', 'return false'));
  const host = b.querySelector('main sc-hq-shell'); let content = ''; let shell = '';
  if (host) { content = host.outerHTML; const mark = document.createElement('lv-slot'); host.replaceWith(mark); shell = b.innerHTML; mark.replaceWith(host); }
  return { content, shell, html: b.innerHTML, htmlAttrs: attrs(document.documentElement), bodyAttrs: attrs(document.body), canvases, urls, scrollH: document.documentElement.scrollHeight, bodyBg: getComputedStyle(document.body).backgroundColor, htmlBg: getComputedStyle(document.documentElement).backgroundColor };
}

/* ---------- node side ---------- */
const files = new Map(); // abs url -> file name
async function download(context, abs) {
  if (files.has(abs)) return files.get(abs);
  const u = new URL(abs);
  let name = decodeURIComponent(path.basename(u.pathname)).replace(/[^\w.-]/g, '_') || 'file';
  if ([...files.values()].includes(name)) name = files.size + '-' + name;
  try {
    const res = await context.request.get(abs);
    if (!res.ok()) throw new Error('HTTP ' + res.status());
    fs.writeFileSync(path.join(OUT, 'files', name), await res.body());
    files.set(abs, name);
  } catch (e) { console.error('download failed', abs, e.message); files.set(abs, null); }
  return files.get(abs);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const cmpPath = (a, b) => { const x = a.split('/').map(Number), y = b.split('/').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1); } return 0; };
const splitSel = (list) => { const out = []; let depth = 0, buf = ''; for (const ch of list) { if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth--; if (ch === ',' && depth === 0) { out.push(buf.trim()); buf = ''; } else buf += ch; } if (buf.trim()) out.push(buf.trim()); return out; };
const ROOT = /^(html|body|:root)(?![\w-])((?:[.#:](?:[\w-]+)(?:\((?:[^()]|\([^()]*\))*\))?|\[[^\]]*\])*)\s*(?:>\s*)?/i;
const stats = { rootSel: 0, phoneOnly: 0, desktopOnly: 0, dropped: 0, both: 0, fixed: 0, vunits: 0, idSel: 0, kept: 0, total: 0 };
function rewriteSelector(sel, mode) {
  return splitSel(sel).map((part) => {
    // html / :root → .lv-root, body → .lv-body (two elements: `html[data-x] body { … }` must not land on html)
    let rest = part, out = '', isRoot = false, hasHtml = false;
    for (let m = ROOT.exec(rest); m; m = ROOT.exec(rest)) {
      isRoot = true;
      const cls = m[1].toLowerCase() === 'body' ? '.lv-body' : '.lv-root';
      if (cls === '.lv-root') hasHtml = true;
      out += (out ? ' ' : '') + cls + (m[2] || '');
      rest = rest.slice(m[0].length);
    }
    if (isRoot) stats.rootSel++;
    if (/#[a-zA-Z]/.test(rest.replace(/\[[^\]]*\]/g, ''))) stats.idSel++;
    // compose.cjs prefixes every captured id per screen (`lv3-sc-main`): an #id selector must still match it
    rest = rest.replace(/\[[^\]]*\]/g, (m) => m.replace(/#/g, '\u0001')).replace(/#([A-Za-z][\w-]*)/g, (m, id) => `:is(#${id}, [id$="-${id}"])`).replace(/\u0001/g, '#');
    // the captured <canvas> elements are images in the snapshot
    rest = rest.replace(/(^|[\s>+~(,])canvas(?=[\[.:#\s,>+~)]|$)/g, '$1:is(canvas, img[data-lv-canvas])');
    let head = out;
    if (mode === 'phone') head = ('.lv-phone ' + out).trim();
    else if (mode === 'desktop') head = hasHtml ? out.replace('.lv-root', '.lv-root:not(.lv-phone *)') : ('.lv-root:not(.lv-phone *) ' + out).trim();
    if (!isRoot) return mode === 'both' ? rest : head + ' ' + rest;
    // `body::before` stays ON the element (`.lv-body::before`), it must never become `.lv-body ::before`
    return head + (rest ? (rest.startsWith(':') ? '' : ' ') + rest : '');
  }).join(', ');
}
function rewriteDecls(body) {
  // never touch data: URIs
  return body.split(/(url\((?:"[^"]*"|'[^']*'|[^)]*)\))/).map((seg, i) => {
    if (i % 2) return seg;
    let s = seg;
    // fixed always opens a stacking context, absolute only with a z-index: keep it with isolation
    // position: fixed is kept: .lv-root is its containing block (contain: layout in lv-base.css)
    s = s.replace(/position:\s*fixed/g, (m) => { stats.fixed++; return m; });
    s = s.replace(/(\d*\.?\d+)(dvh|svh|lvh|vh)\b/g, (m, n) => { stats.vunits++; return n + 'cqh'; });
    s = s.replace(/(\d*\.?\d+)(dvw|svw|lvw|vw)\b/g, (m, n) => { stats.vunits++; return n + 'cqw'; });
    s = s.replace(/(\d*\.?\d+)vmin\b/g, '$1cqmin').replace(/(\d*\.?\d+)vmax\b/g, '$1cqmax');
    return s;
  }).join('');
}
const VIEWPORTISH = /(width|height|orientation|pointer|hover|aspect-ratio)/;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const sheetOrder = []; const sheetMap = new Map(); // key -> { href, rules: Map(p -> rule), keep: Set(p) }
  const mediaTruth = { desktop: {}, phone: {} };
  const loadedFonts = [];
  const fontFiles = new Map(); const fontCss = new Set(); const pendingBodies = [];
  const meta ={ commit: null, base: BASE, pages: [] };
  let reqContext = null;

  const openSignedIn = async (viewport, dpr, mobile) => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile });
      await context.addInitScript(() => { try { localStorage.setItem('sc.beta', JSON.stringify({ shell: true })); } catch {} });
      // the app's fonts come from a cross-origin @import: keep what the page itself loads
      context.on('response', (r) => {
        const u = r.url();
        if (/^https:\/\/fonts\.gstatic\.com\//.test(u) && !fontFiles.has(u)) {
          const fname = path.basename(new URL(u).pathname).replace(/[^\w.-]/g, '_');
          fontFiles.set(u, fname);
          pendingBodies.push(r.body().then((buf) => fs.writeFileSync(path.join(OUT, 'files', fname), buf)).catch(() => fontFiles.delete(u)));
        } else if (/^https:\/\/fonts\.googleapis\.com\/css/.test(u)) pendingBodies.push(r.text().then((t) => { fontCss.add(t); }).catch(() => {}));
      });
      const page = await context.newPage();
      await testSession({ page });
      await page.goto(BASE + '/hq', { waitUntil: 'domcontentloaded' });
      const ok =await page.waitForSelector('main sc-hq-shell', { timeout: 40000 }).then(() => true).catch(() => false);
      await page.waitForTimeout(1500);
      await Promise.all(pendingBodies);
      await page.close();
      if (ok) return context;
      console.error('not signed in, attempt', attempt);
      await context.close();
    }
    throw new Error('test session never came up');
  };
  for (const [vp, viewport, dpr, mobile] of VPS) {
    const context = await openSignedIn(viewport, dpr, mobile);
    reqContext = reqContext || context;
    const page = await context.newPage();
    await testSession({ page });
    // warm-up: the first route after sign-in renders before the account data is there
    await page.goto(BASE + '/hq', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('main sc-hq-shell', { timeout: 40000 }).catch(() => {});
    await page.waitForTimeout(4000);
    for (const [name, route] of ROUTES) {
      await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('main sc-hq-shell', { timeout: 40000 }).catch(() => {});
      await page.waitForTimeout(8000);
      await page.screenshot({ path: path.join(OUT, 'shots', `${name}-${vp}.png`) });
      const css = await page.evaluate(collectCss);
      Object.assign(mediaTruth[vp], css.media);
      loadedFonts.push(...css.loaded);
      for (const s of css.sheets) {
        if (!sheetMap.has(s.key)) { sheetMap.set(s.key, { href: s.href, rules: new Map(), keep: new Set() }); sheetOrder.push(s.key); }
        const entry = sheetMap.get(s.key);
        for (const r of s.rules) { if (!entry.rules.has(r.p)) entry.rules.set(r.p, r); if (r.t !== 'style' || r.m || s.key.startsWith('L:')) entry.keep.add(r.p); } // the global sheet is kept whole: new parts of a design use its helpers (.sc-action--primary …)
      }
      const snap = await page.evaluate(snapshotDom);
      // canvas captures: only the canvas itself, transparent around it
      const shown = [];
      for (const c of snap.canvases.filter((x) => x.show)) {
        const file = `canvas-${name}-${vp}-${c.i}.png`;
        await page.addStyleTag({ content: `html,body{background:transparent!important} body *{visibility:hidden!important} canvas[data-lv-canvas="${c.i}"]{visibility:visible!important}` }).then(async (tag) => {
          const clip = { x: Math.max(0, c.x), y: Math.max(0, c.y), width: Math.min(viewport.width, c.x + c.w) - Math.max(0, c.x), height: Math.min(viewport.height, c.y + c.h) - Math.max(0, c.y) };
          await page.screenshot({ path: path.join(OUT, 'files', file), omitBackground: true, clip });
          await tag.evaluate((el) => el.remove());
        });
        shown.push({ ...c, file });
      }
      const fix = async (h) => {
        for (const abs of snap.urls) { const f = await download(context, abs); h = h.split('LVURL(' + abs + ')').join(f ? REF + f : ''); }
        return h.replace(/<img\b([^>]*?)data-lv-canvas="(\d+)"([^>]*)>/g, (whole, a, i, b) => { const c = shown.find((x) => String(x.i) === i); return c ? `<img${a}data-lv-canvas="${i}" src="${REF}${c.file}"${b}>` : ''; });
      };
      const html = await fix(snap.html);
      const ha = snap.htmlAttrs; const style = ha.style || '';
      const rootAttrs = Object.entries(ha).filter(([k]) => !['lang', 'style', 'class'].includes(k)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
      const cls = ['lv-root', ha.class || ''].join(' ').trim();
      const bodyCls = ['lv-body', snap.bodyAttrs.class || ''].join(' ').trim();
      const bodyAttrs = Object.entries(snap.bodyAttrs).filter(([k]) => !['class', 'style'].includes(k)).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
      const open = `<div class="${cls}"${rootAttrs}${style ? ` style="${esc(style)}"` : ''}><div class="${bodyCls}"${bodyAttrs}>\n`;
      const close = `\n</div></div>\n`;
      const wrapped = open + html + close;
      if (snap.shell) {
        fs.writeFileSync(path.join(OUT, 'snap', `${name}-${vp}.shell.html`), open + (await fix(snap.shell)) + close);
        fs.writeFileSync(path.join(OUT, 'snap', `${name}-${vp}.content.html`), (await fix(snap.content)) + '\n');
      }
      fs.writeFileSync(path.join(OUT, 'snap', `${name}-${vp}.html`), wrapped);
      meta.pages.push({ name, route, viewport: vp, size: viewport, scrollHeight: snap.scrollH, htmlAttrs: ha, bodyClass: snap.bodyAttrs.class, bodyBg: snap.bodyBg, htmlBg: snap.htmlBg, canvases: shown, snapBytes: wrapped.length });
      console.error('captured', name, vp, wrapped.length, 'bytes', shown.length, 'canvas');
    }
    if (vp !== VPS[0][0]) await context.close();
  }

  /* ---------- CSS union ---------- */
  const fontLoaded = (r) => loadedFonts.some((f) => f.family === r.family && (String(f.weight) === String(r.weight) || !r.weight) && (!r.range || f.range.replace(/\s/g, '').toLowerCase() === r.range.replace(/\s/g, '').toLowerCase()));
  const chunks = []; const keyframes = [];
  for (const key of sheetOrder) {
    const { href, rules, keep } = sheetMap.get(key);
    const paths = [...rules.keys()].sort(cmpPath);
    for (const p of paths) {
      const r = rules.get(p); stats.total++;
      if (!keep.has(p)) continue;
      if (r.t === 'font') { if (fontLoaded(r)) chunks.push({ href, text: r.text }); continue; }
      if (r.t === 'keyframes') { keyframes.push({ href, name: r.name, text: r.text }); continue; }
      const vpConds = r.w.filter(([k, c]) => k === 'media' && VIEWPORTISH.test(c)).map(([, c]) => c);
      const D = vpConds.every((c) => mediaTruth.desktop[c] === true);
      const P = vpConds.every((c) => mediaTruth.phone[c] === true);
      if (!D && !P) { stats.dropped++; continue; }
      const mode = D && P ? 'both' : P ? 'phone' : 'desktop';
      stats[mode === 'both' ? 'both' : mode === 'phone' ? 'phoneOnly' : 'desktopOnly']++;
      let text;
      if (r.t === 'style') text = r.body != null ? `${rewriteSelector(r.sel, mode)} { ${rewriteDecls(r.body)} }` : rewriteDecls(r.text);
      else text = r.text;
      const outer = r.w.filter(([k, c]) => !(k === 'media' && VIEWPORTISH.test(c)));
      for (const [k, c] of outer.slice().reverse()) text = `@${k} ${c} { ${text} }`;
      chunks.push({ href, text }); stats.kept++;
    }
  }
  let body = chunks.map((c) => c.text).join('\n');
  const usedKf = keyframes.filter((k, i, a) => a.findIndex((x) => x.name === k.name && x.text === k.text) === i && new RegExp('(^|[\\s,:])' + k.name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&') + '([\\s,;}]|$)').test(body));
  const all = chunks.concat(usedKf.map((k) => ({ href: k.href, text: k.text })));
  // url() → files/
  let css = '';
  for (const c of all) {
    let text = c.text; const found = [];
    text.replace(/url\("data:[^"]*"\)/g, '').replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (whole, q, raw) => { const u = raw.trim(); if (u && !/^(data:|#)/i.test(u)) found.push(u); return whole; });
    for (const u of [...new Set(found)]) {
      const abs = new URL(u, c.href).href;
      const f = await download(reqContext, abs);
      text = text.split(u).join(f ? 'files/' + f : u);
    }
    css += text + '\n';
  }
  // @font-face blocks of the fonts the pages really fetched
  const faces = new Set();
  for (const t of fontCss) for (const block of t.match(/@font-face\s*\{[^}]*\}/g) || []) {
    const m = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/.exec(block);
    if (m && fontFiles.has(m[1])) faces.add(block.replace(m[1], 'files/' + fontFiles.get(m[1])).replace(/\s+/g, ' '));
  }
  css = [...faces].join('\n') + '\n' + css;
  meta.fonts = [...fontFiles.values()];
  css = '/* Captured from the running prototype (' + BASE + '), rewritten for the concept page — see capture-live.cjs header. */\n' + css;
  fs.writeFileSync(path.join(OUT, 'live.css'), css);
  meta.css = { bytes: css.length, stats, keyframes: usedKf.length, mediaDesktop: mediaTruth.desktop, mediaPhone: mediaTruth.phone };
  meta.files = [...files.entries()].map(([u, f]) => ({ url: u.replace(BASE, ''), file: f }));
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 1));
  console.log(JSON.stringify({ css: css.length, stats, keyframes: usedKf.length, files: files.size, pages: meta.pages.map((p) => `${p.name}-${p.viewport}:${p.snapBytes}`) }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
