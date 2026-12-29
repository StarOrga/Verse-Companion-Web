import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chooseBase, lastDeployedSha, runsUrl } from './edge-deploy-base.mjs';

// Linear history a < b < c < d.
const line = 'abcd';
const isAncestor = (x, y) => line.includes(x) && line.includes(y) && line.indexOf(x) <= line.indexOf(y);

test('a push whose run was replaced is covered by the next one', () => {
  // a deployed, b was dropped from the queue, c runs: the range starts at a and so holds b.
  assert.equal(chooseBase({ deployed: 'a', head: 'c', isAncestor }), 'a');
});

test('an old run started again never deploys old code over newer', () => {
  assert.equal(chooseBase({ deployed: 'd', head: 'b', isAncestor }), 'HEAD');
});

test('no known success, or one outside this history, leaves the choice to the fallback', () => {
  assert.equal(chooseBase({ deployed: null, head: 'c', isAncestor }), '');
  assert.equal(chooseBase({ deployed: 'x', head: 'c', isAncestor }), '');
});

test('reads the newest successful push run of main', async () => {
  const sha = '0123456789abcdef0123456789abcdef01234567';
  let asked;
  const fetchImpl = async (url, init) => {
    asked = { url, auth: init.headers.authorization };
    return Response.json({ workflow_runs: [{ head_sha: sha }] });
  };
  assert.equal(await lastDeployedSha({ repo: 'o/r', token: 't', fetchImpl }), sha);
  assert.deepEqual(asked, { url: runsUrl('o/r'), auth: 'Bearer t' });
  const q = new URL(asked.url).searchParams;
  assert.deepEqual([q.get('branch'), q.get('event'), q.get('status')], ['main', 'push', 'success']);
});

test('no run yet is null, a refused request is an error', async () => {
  assert.equal(await lastDeployedSha({ repo: 'o/r', fetchImpl: async () => Response.json({ workflow_runs: [] }) }), null);
  await assert.rejects(lastDeployedSha({ repo: 'o/r', fetchImpl: async () => new Response('', { status: 403 }) }), /403/);
});

test('the workflow uses it, may read runs, and keeps the migration guard', () => {
  const yml = readFileSync(new URL('../.github/workflows/edge-functions-deploy.yml', import.meta.url), 'utf8');
  assert.match(yml, /node scripts\/edge-deploy-base\.mjs/);
  assert.match(yml, /permissions:\n {6}contents: read\n {6}actions: read/);
  assert.match(yml, /node scripts\/check-applied-migrations\.mjs --ref/);
});
