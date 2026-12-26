// Runs the real script against a fake `gh` and a local site: no GitHub, no live host.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const SCRIPT = fileURLToPath(new URL('./verify-ship-live.mjs', import.meta.url));
const SHA = 'f'.repeat(40); // in no clone, so everything is asked from the fake gh

async function verify({ merged, served, deployment }, args = ['--once']) {
  const dir = mkdtempSync(join(tmpdir(), 'scc-verify-'));
  const gh = join(dir, 'gh');
  const pkg = Buffer.from(JSON.stringify({ version: merged })).toString('base64');
  writeFileSync(gh, `#!${process.execPath}
const path = process.argv[3];
const answer = path.includes('/statuses') ? [{ state: ${JSON.stringify(deployment ?? null)} }]
  : path.includes('/deployments') ? ${deployment ? '[{ id: 1 }]' : '[]'}
  : path.includes('/contents/package.json') ? { content: ${JSON.stringify(pkg)} } : {};
console.log(JSON.stringify(answer));
`);
  chmodSync(gh, 0o755);
  const site = createServer((_req, res) => res.end(JSON.stringify({ current: served })));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  try {
    const child = spawn(process.execPath, [SCRIPT, '--web', '--sha', SHA, '--pr', 'PR', '--changed', 'x', ...args], {
      env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, VERIFY_SITE: `http://127.0.0.1:${site.address().port}` },
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    const code = await new Promise((r) => child.on('close', r));
    return { code, out };
  } finally {
    site.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
// A script on the PATH without an extension is not found by execFile on Windows.
const opts = { skip: process.platform === 'win32' };

test('a merge whose own build was skipped is live once a newer version is served', opts, async () => {
  for (const deployment of [undefined, 'failure', 'pending']) {
    const { code, out } = await verify({ merged: '1.2.3', served: '1.2.4', deployment });
    assert.equal(code, 0, String(deployment));
    assert.match(out, /neuere\nVersion aus/);
  }
});
test('the own version without a green deployment proves nothing yet', opts, async () => {
  const { code, out } = await verify({ merged: '1.2.3', served: '1.2.3' });
  assert.equal(code, 1);
  assert.match(out, /noch nicht durch/);
});
test('a green deployment is live, and not while the site still serves the version before', opts, async () => {
  const live = await verify({ merged: '1.2.3', served: '1.2.3', deployment: 'success' });
  assert.equal(live.code, 0);
  assert.match(live.out, /Production-Deployment/);
  assert.equal((await verify({ merged: '1.2.3', served: '1.2.2', deployment: 'success' })).code, 1);
});
test('a deployment in state error is reported as failed at once, without polling to the timeout', opts, async () => {
  const { code, out } = await verify({ merged: '1.2.3', served: '1.2.2', deployment: 'error' }, ['--timeout', '3', '--interval', '1']);
  assert.equal(code, 1);
  assert.match(out, /fehlgeschlagen/);
});
