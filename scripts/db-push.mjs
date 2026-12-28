#!/usr/bin/env node
// npm run db:push — a backup first, then `supabase db push` (docs/backup.md).
//
//   npm run db:push [-- --include-all]      further flags go to the CLI
//   npm run db:push -- --no-backup          deliberately without (a table drop then has no way back)
//
// The backup runs as the GitHub workflow user-data-backup.yml: its keys live there, not on this machine.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
const cliArgs = args.filter((a) => a !== '--no-backup');
const WORKFLOW = 'user-data-backup.yml';
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stop(why) {
  console.error(`db:push stopped, nothing was applied: ${why}`);
  console.error('Fix it, or push without a backup on purpose: npm run db:push -- --no-backup');
  process.exit(1);
}

async function backupFirst() {
  let secrets;
  try {
    secrets = gh('secret', 'list', '--json', 'name', '--jq', '.[].name').split(/\s+/);
  } catch {
    stop('gh could not read the repository settings (gh auth status)');
  }
  if (!secrets.includes('BACKUP_PASSPHRASE')) {
    console.warn('WARNING: no backup is set up yet (docs/backup.md § Setup), pushing without one.');
    return;
  }
  const reason = `migration-${randomBytes(3).toString('hex')}`;
  try {
    gh('workflow', 'run', WORKFLOW, '-f', `reason=${reason}`);
  } catch {
    stop('the backup workflow could not be started');
  }
  console.log(`backup ${reason} started, waiting (usually 2 to 4 minutes) …`);
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    await sleep(10_000);
    let runs;
    try {
      runs = JSON.parse(gh('run', 'list', '--workflow', WORKFLOW, '--limit', '20', '--json', 'displayTitle,status,conclusion,url'));
    } catch {
      continue; // one failed poll is no failed backup
    }
    const run = runs.find((r) => r.displayTitle.includes(reason));
    if (run?.status !== 'completed') continue;
    if (run.conclusion !== 'success') stop(`the backup failed, ${run.url}`);
    console.log('backup complete.');
    return;
  }
  stop('the backup did not finish within 20 minutes');
}

if (!args.includes('--no-backup')) await backupFirst();
const res = spawnSync('supabase', ['db', 'push', '--remote', '--yes', ...cliArgs], { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(res.status ?? 1);
