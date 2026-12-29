import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Sessions work from these pages, so a link or an `npm run` in them must lead somewhere.
// Plans, concepts and the ReadMe pages (site URLs, not files) stay out; so do backticked
// paths, which often name runtime files or other repositories.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = /^docs\/(concepts|superpowers|readme-io\/pages)\//;
const under = (dir) =>
  readdirSync(join(root, dir), { recursive: true })
    .map((f) => `${dir}/${f.replaceAll('\\', '/')}`)
    .filter((f) => f.endsWith('.md') && !SKIP.test(f));
const pages = [
  'CLAUDE.md',
  'README.md',
  '.claude/CLAUDE.md',
  'data-uploader/README.md',
  ...under('.claude/deep-knowledge'),
  ...under('docs'),
];
const read = (page) => readFileSync(join(root, page), 'utf8');

test('relative links in the repo instructions and docs resolve', () => {
  const dead = [];
  for (const page of pages) {
    // Code blocks and code spans hold example markup such as `![alt](src)`.
    const prose = read(page).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    for (const [, link] of prose.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(link) || link.includes('node_modules/')) continue;
      if (!existsSync(resolve(root, dirname(page), link))) dead.push(`${page} -> ${link}`);
    }
  }
  assert.deepEqual(dead, []);
});

test('every `npm run` they name is a script of some package here', () => {
  const scripts = new Set(
    ['package.json', 'data-uploader/package.json'].flatMap((p) =>
      Object.keys(JSON.parse(read(p)).scripts ?? {}),
    ),
  );
  // Scripts of the sibling repos these pages talk about (VC-App contracts, StarUI).
  for (const name of ['contracts:sync', 'contracts:check', 'inventory']) scripts.add(name);
  const dead = [];
  for (const page of pages) {
    for (const [, name] of read(page).matchAll(/\bnpm run (?:-s )?([a-z0-9][\w:.-]*[\w])/gi)) {
      if (!scripts.has(name)) dead.push(`${page} -> npm run ${name}`);
    }
  }
  assert.deepEqual(dead, []);
});
