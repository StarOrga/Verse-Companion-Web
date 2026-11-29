#!/usr/bin/env node
/**
 * Round 4 generator: assets/04/round.tpl.html → rounds/04.html.
 * The template is the round fragment with two directives, so the captured live markup (55-65 KB per screen)
 * is never written by hand:
 *
 *   <!--@live shell="start-desktop"-->  …page content…  <!--@/live-->
 *       the captured app frame (background scene, top bar, footer, launchers) with the block's inner
 *       markup placed where the HQ page content was. `shell` is a file stem under snap/ (…shell.html).
 *   <!--@live shell="storage-phone" phone-->  …  <!--@/live-->
 *       the same inside the phone frame (.lv-phone, 390 x 844).
 *   <!--@content name="storage-desktop"-->
 *       the captured page content itself (snap/<name>.content.html), for a page a design leaves as it is.
 *
 * Every id of the captured markup gets a per-instance prefix (the same frame appears many times on the page).
 *
 * CSS: the template names its stylesheets as `<style data-live-css="assets/04/x.css" data-scope="<design id>">`.
 * The build would scope each under `[data-design="<id>"]`, but the design overview shows a CLONE of a screen
 * outside that section, where such rules never match (the preview came out unstyled). So this generator inlines
 * the files itself, scoped to the wrapper it puts around each live screen (which the clone keeps):
 *   - a file every design names (the app's CSS, the wrapper rules) once, under `.mk-live`;
 *   - a file only one design names (design-b.css) under that design's wrapper `.mk-<design id>`, so a rule
 *     like "hide the frame's own search" stays inside its design.
 *
 *   <!--@part name="rail-desktop"-->
 *       a captured element on its own (snap/<name>.html), e.g. the live HQ rail.
 *
 *   node assets/04/tools/compose.cjs "<PLUGIN_ROOT>" [--round=05]   (any cwd)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const A = path.resolve(__dirname, '..');
const SRC = path.resolve(A, '..', '..');
// A later round reuses this round's captures: --round=05 (or LV_ROUND=05) reads assets/05/round.tpl.html, writes
// rounds/05.html and looks a snap up in assets/05/snap first, then here.
const ROUND = ((process.argv.find((a) => /^--round=\d+$/.test(a)) || '').split('=')[1]) || process.env.LV_ROUND || '04';
const R = path.resolve(SRC, 'assets', ROUND);
const DIRS = R === A ? [A] : [R, A];
const read = (rel) => {
  for (const d of DIRS) { const f = path.join(d, rel); if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8'); }
  throw new Error('not found in ' + DIRS.map((d) => path.basename(d)).join(' / ') + ': ' + rel);
};

function snapIds() {
  const ids = new Set();
  for (const d of DIRS) {
    const s = path.join(d, 'snap');
    if (!fs.existsSync(s)) continue;
    for (const f of fs.readdirSync(s)) for (const m of fs.readFileSync(path.join(s, f), 'utf8').matchAll(/\sid="([^"]+)"/g)) ids.add(m[1]);
  }
  return ids;
}
function prefixIds(html, ids, prefix) {
  const esc = (s) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
  for (const id of ids) {
    const e = esc(id);
    html = html
      .replace(new RegExp('(\\s(?:id|for|aria-controls|aria-owns|aria-activedescendant|aria-labelledby|aria-describedby)=")' + e + '(")', 'g'), '$1' + prefix + id + '$2')
      .replace(new RegExp('((?:href|xlink:href)="#)' + e + '(")', 'g'), '$1' + prefix + id + '$2')
      .replace(new RegExp('(url\\(#)' + e + '(\\))', 'g'), '$1' + prefix + id + '$2');
  }
  return html;
}
const LIVE_STYLE = /<style\b[^>]*\bdata-live-css="([^"]+)"[^>]*>[\s\S]*?<\/style\s*>\s*/g;
const CSS_URL = /url\(\s*(['"]?)(?!data:|#|\{\{)([^'")]+)\1\s*\)/g;

/** The round's CSS, scoped to the live-screen wrappers (see the header). */
function liveStyle(tpl, pluginRoot) {
  const { scopeCss } = require(path.join(pluginRoot, 'scripts', 'concept-live-css.js'));
  const scopesOf = new Map();
  for (const m of tpl.matchAll(LIVE_STYLE)) {
    const scope = (/data-scope="([\w-]+)"/.exec(m[0]) || [])[1] || '';
    if (!scopesOf.has(m[1])) scopesOf.set(m[1], new Set());
    scopesOf.get(m[1]).add(scope);
  }
  const files = [...scopesOf.keys()];
  let out = '.mk-live { display: contents; }\n';
  for (const rel of files) {
    const dir = path.posix.dirname(rel.replace(/\\/g, '/')); // e.g. assets/04
    // a relative url(...) of the file → the bridge path next to the page
    const css = fs.readFileSync(path.resolve(SRC, rel), 'utf8').replace(CSS_URL, (m, q, u) => 'url("{{slug}}/' + dir + '/' + u + '")');
    const scopes = [...scopesOf.get(rel)];
    const scope = scopes.length === 1 && scopes[0] ? '.mk-' + scopes[0] : '.mk-live';
    const scoped = scopeCss(css, scope);
    if (scoped.problems.length) throw new Error(rel + ': ' + scoped.problems.join(' · '));
    out += scoped.css + '\n';
  }
  return { css: out, files };
}

/** @param design  force the design id of every block (preview renders one block on its own) */
function compose(tpl, pluginRoot, design) {
  const ids = snapIds();
  let n = 0;
  let out = tpl.replace(/<!--@content name="([\w-]+)"-->/g, (m, name) => read(`snap/${name}.content.html`));
  // <!--@part name="rail-desktop"--> : a captured element on its own (snap/<name>.html), e.g. the live HQ rail
  out = out.replace(/<!--@part name="([\w-]+)"-->/g, (m, name) => read(`snap/${name}.html`));
  out = out.replace(/<!--@live shell="([\w-]+)"( phone)?-->([\s\S]*?)<!--@\/live-->/g, (m, name, phone, inner, offset, whole) => {
    n++;
    const shell = read(`snap/${name}.shell.html`);
    if (!shell.includes('<lv-slot></lv-slot>')) throw new Error(`snap/${name}.shell.html has no slot`);
    const html = prefixIds(shell.replace('<lv-slot></lv-slot>', () => inner), ids, `lv${n}-`);
    const before = [...whole.slice(0, offset).matchAll(/<section\b[^>]*\bdata-design="([\w-]+)"/g)];
    const id = design || (before.length ? before[before.length - 1][1] : '');
    return `<div class="mk-live${id ? ' mk-' + id : ''}">${phone ? `<div class="lv-phone">${html}</div>` : html}</div>`;
  });
  if (/<!--@(live|content|part|\/live)/.test(out)) throw new Error('an @live / @content directive did not resolve (check the spelling and the closing <!--@/live-->)');
  let files = [];
  if (pluginRoot) {
    const style = liveStyle(tpl, pluginRoot);
    files = style.files;
    out = out.replace(LIVE_STYLE, '');
    const at = out.search(/<section\b[^>]*\bdata-design=/);
    if (at < 0) throw new Error('no <section data-design="…"> in the template');
    out = out.slice(0, at) + `<style data-lv-live="${files.join(' ')}">\n${style.css.replace(/<\/style/gi, '<\\/style')}</style>\n` + out.slice(at);
  }
  return { html: out, screens: n, files };
}
module.exports = { compose, liveStyle, A, R, SRC, ROUND };

if (require.main === module) {
  const plugin = process.argv[2] || process.env.LV_PLUGIN_ROOT;
  if (!plugin) { console.error('usage: compose.cjs "<PLUGIN_ROOT>"'); process.exit(1); }
  const tplPath = path.join(R, 'round.tpl.html');
  const { html, screens, files } = compose(fs.readFileSync(tplPath, 'utf8'), plugin);
  const target = path.resolve(SRC, 'rounds', ROUND + '.html');
  fs.writeFileSync(target, html);
  console.log(`composed ${screens} live screens, css ${files.join(' + ')} → ${path.relative(process.cwd(), target)} (${html.length} bytes)`);
}
