#!/usr/bin/env node
// ============================================================
// check-file-size.mjs — very long source files may only shrink
//
// WHY: codex-detail.component.ts reached 6130 lines one feature at a time.
// Splitting them all now would be a project of its own; this stops the growth
// (audit 2026-12-25).
//
// RULE: a source file stays at or below 1500 lines. The ones already above are
// listed with their size in scripts/file-size-baseline.json and may not grow by
// more than 20 lines past it (a fix must not need a refactor first).
// `--update` writes the current sizes down; it never raises one and never adds
// a file. Specs, generated files and data tables are not looked at.
// Runs in web-ci, not in `prebuild`: it must never hold back a deploy.
// ============================================================
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_LINES = 1500;
export const SLACK = 20;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'scripts', 'file-size-baseline.json');
const SOURCE_RE = /\.(ts|js|mjs|cjs|py|rs|scss|css|html)$/;
const SKIP_RE = /(^|\/)(docs|public|node_modules|dist|vendor|brand)\/|\.(spec|test)\.[a-z]+$|(^|\/)test_[^/]+\.py$|(^|\/)tests?\/|\.generated\.|\.min\.|database\.types\.ts$|(^|\/)fonts\.ts$/;

export const isChecked = (file) => SOURCE_RE.test(file) && !SKIP_RE.test(file);

/** @returns {{ file: string, lines: number, limit: number }[]} */
export function tooLong(sizes, baseline) {
  return Object.entries(sizes)
    .map(([file, lines]) => ({ file, lines, limit: file in baseline ? baseline[file] + SLACK : MAX_LINES }))
    .filter((f) => f.lines > f.limit);
}

/** Lower sizes only; a file back at or under the limit leaves the list for good. */
export function shrunk(sizes, baseline) {
  return Object.fromEntries(Object.entries(baseline)
    .filter(([file]) => sizes[file] > MAX_LINES)
    .map(([file, lines]) => [file, Math.min(lines, sizes[file])]));
}

function measure() {
  let listed;
  try {
    listed = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0');
  } catch {
    return null; // a build without git (an export): nothing to compare
  }
  const sizes = {};
  for (const file of listed.filter(isChecked)) {
    try {
      sizes[file] = readFileSync(path.join(ROOT, file), 'utf8').split('\n').length - 1;
    } catch {
      // deleted in the working tree, or left out by .vercelignore
    }
  }
  return sizes;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const sizes = measure();
  if (!sizes) {
    console.log('check-file-size: no git checkout, skipped');
  } else if (process.argv.includes('--update')) {
    writeFileSync(BASELINE, `${JSON.stringify(shrunk(sizes, baseline), null, 2)}\n`);
    console.log('check-file-size: baseline updated (only downwards)');
  } else {
    const bad = tooLong(sizes, baseline);
    for (const f of bad) console.error(`check-file-size: ${f.file} has ${f.lines} lines, allowed are ${f.limit}. Teil auslagern: move one concern into its own file.`);
    if (bad.length) process.exit(1);
    console.log(`check-file-size: ok (${Object.keys(sizes).length} files, ${Object.keys(baseline).length} still above ${MAX_LINES})`);
  }
}
