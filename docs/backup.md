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

Works in the browser alone, also on a phone.

1. [Create the bucket](https://dash.cloudflare.com/115d75098864fcf13d36dc1aec1d874a/r2/new) with the name
   `vc-user-backup`. No public access, no custom domain, no jurisdiction (that would be another endpoint).
2. [R2 API tokens](https://dash.cloudflare.com/115d75098864fcf13d36dc1aec1d874a/r2/api-tokens): token with "Object
   Read & Write" for this one bucket only, no expiry. Cloudflare shows the access key id and the secret once.
3. Make a passphrase (at least 20 characters) and store it in the password manager **first**. Without it no backup can
   be read, by nobody.
4. [Add three repository secrets](https://github.com/StarOrga/Verse-Companion-Web/settings/secrets/actions/new):
   `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY`, `BACKUP_PASSPHRASE` (or `gh secret set <name>`, which asks
   for the value). Another account or bucket name: `BACKUP_R2_ACCOUNT_ID`, `BACKUP_R2_BUCKET`.
5. First run including the trial restore: `gh workflow run user-data-backup.yml -f reason=first -f drill=true`

Whether the live database and the private files can be read, without a bucket and without storing anything:
`gh workflow run user-data-backup.yml -f check=true`. A green check is **not** a backup.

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
