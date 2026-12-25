# User-data backup

Nightly (01:40 UTC) and before every `npm run db:push`, `.github/workflows/user-data-backup.yml` copies what only
users can give us into a private R2 bucket of our own. Kept: 30 days, and never fewer than the newest seven.

| Stored | Content |
|---|---|
| `db/<stamp>.sql.gz.enc` | Data of `public` and `auth`, without the game catalog, logs and live sign-in tokens (`EXCLUDED_TABLES` in `scripts/backup/lib.mjs`). A new table is included by itself. |
| `files/<bucket>/<hash>.enc` | Private files (`feedback-images`, `game-telemetry-recordings`), one copy per version, shared by all nights |
| `manifests/<stamp>.json.enc` | Row counts, checksum, file list. Written last: without it a run is no backup. |

Everything is encrypted before it leaves the runner (AES-256-GCM, key from `BACKUP_PASSPHRASE`). The repository and its
logs are public, so the scripts print counts only; keep it that way when you change them.

Deleted accounts: their rows and files stay in older backups until those expire, at most 30 days.

Alarms: a failed run turns the workflow red and GitHub mails the owner. On Sundays the newest backup is loaded into an
empty database built from the migrations, every row count is compared, and a random file is decrypted.

## Setup (once)

1. Cloudflare dashboard, R2: create a bucket, e.g. `vc-user-backup`. No public access, no custom domain.
2. R2, "Manage API tokens": token with "Object Read & Write" for this one bucket only. Note account id, access key id
   and secret.
3. Make a passphrase (at least 20 characters) and store it in the password manager **first**. Without it no backup can
   be read, by nobody.
4. In the checkout, one command per value (`gh` asks for it, nothing lands in the shell history):

   ```
   gh secret set BACKUP_R2_ACCOUNT_ID
   gh secret set BACKUP_R2_BUCKET
   gh secret set BACKUP_R2_ACCESS_KEY_ID
   gh secret set BACKUP_R2_SECRET_ACCESS_KEY
   gh secret set BACKUP_PASSPHRASE
   ```
5. First run including the trial restore: `gh workflow run user-data-backup.yml -f reason=first -f drill=true`

Until `BACKUP_PASSPHRASE` exists the nightly run fails (on purpose, a missing backup must not look green) and
`npm run db:push` only warns.

## Restore

Set the five `BACKUP_*` values in the shell, then:

```
node scripts/backup/restore.mjs --list
node scripts/backup/restore.mjs --out=../vc-restore --stamp=20261225T014000Z [--files]
```

`data.sql` and `files/` are then **unencrypted** on disk, outside the checkout. Delete them afterwards.

- **A few rows or one account**: load the backup into the local stack (`supabase db start`, then `--drill`), look the
  rows up there, copy exactly those into production. This is the normal case.
- **Everything, into a new project**: apply the migrations (`supabase db push`), truncate the tables they seed, run
  `data.sql` with `psql` as `postgres` (it switches triggers off for its session), upload `files/<bucket>/…` to the same
  paths, upload the current patch again with the Data Uploader. Users sign in again; passwords and linked accounts are
  part of the backup.
- **Never** run `data.sql` against the live project as it is: it only inserts and stops at the first row that exists.

Restoring is a decision of its own; no script writes to production.
