#!/usr/bin/env node
// scripts/edge-deploy-base.mjs
// -----------------------------------------------------------------------
// The commit edge-functions-deploy.yml diffs a push against: the head of the
// last push run that deployed successfully, not `event.before`.
//
// Why: GitHub keeps one pending run per concurrency group and drops an older
// pending one. A run that diffs only its own push then never sees the functions
// of the dropped (or failed) push, and production keeps the old code while the
// repo looks healthy. Counting from the last success, the next run picks up
// everything that was left behind.
//
// Prints one line: a sha, `HEAD` when a newer run already deployed this commit
// (re-run of an old run: nothing to do, and never old code over new), or nothing
// when no usable success is known; the workflow then falls back to `event.before`.
//
// Usage: GITHUB_REPOSITORY=o/r GITHUB_TOKEN=… node scripts/edge-deploy-base.mjs
// -----------------------------------------------------------------------
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WORKFLOW = 'edge-functions-deploy.yml';

/** Only push runs count: a manual run may have deployed a hand-picked slug and nothing else. */
export function runsUrl(repo, api = 'https://api.github.com') {
  return `${api}/repos/${repo}/actions/workflows/${WORKFLOW}/runs?branch=main&event=push&status=success&per_page=1`;
}

/** Head sha of the newest successful push run, or null when there is none. Throws when GitHub does not answer. */
export async function lastDeployedSha({ repo, token, api, fetchImpl = fetch }) {
  const res = await fetchImpl(runsUrl(repo, api), {
    headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const sha = (await res.json()).workflow_runs?.[0]?.head_sha;
  return /^[0-9a-f]{40}$/.test(sha ?? '') ? sha : null;
}

/** `isAncestor(a, b)`: a is b or an ancestor of b; false when a commit is unknown. */
export function chooseBase({ deployed, head, isAncestor }) {
  if (!deployed) return '';
  if (isAncestor(deployed, head)) return deployed;
  if (isAncestor(head, deployed)) return 'HEAD';
  return ''; // rewritten history
}

function gitIsAncestor(a, b) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', a, b], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let deployed = null;
  try {
    deployed = await lastDeployedSha({
      repo: process.env.GITHUB_REPOSITORY,
      token: process.env.GITHUB_TOKEN,
      api: process.env.GITHUB_API_URL,
    });
  } catch (e) {
    console.error(`::warning::the last successful deploy could not be read (${e.message})`);
  }
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const base = chooseBase({ deployed, head, isAncestor: gitIsAncestor });
  if (base) console.log(base);
}
