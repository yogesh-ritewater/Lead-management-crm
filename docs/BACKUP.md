# Database backups

GitHub Actions backs up the live database every night at 02:00 IST (`.github/workflows/db-backup.yml`).
Each backup is encrypted and kept for 30 days on its workflow run.

## Setup (once)

In the GitHub repository: **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value |
|---|---|
| `PROD_DATABASE_URL` | The live `DATABASE_URL`, the same as in Vercel |
| `BACKUP_PASSPHRASE` | A long passphrase. Keep it somewhere safe: without it a backup cannot be opened |

Then **Actions → Database backup → Run workflow** makes the first backup straight away.

## Getting a backup

**Actions → Database backup →** pick a run **→ Artifacts →** download `leadcrm_<date>_<time>`.
It is a zip with `leadcrm_<date>_<time>.dump.gpg` inside.

## Restoring

Decrypt it (asks for the passphrase):

```
gpg --output leadcrm.dump --decrypt leadcrm_<date>_<time>.dump.gpg
```

Restore into the local Docker database to look at it first:

```
docker cp leadcrm.dump leadcrm-db:/tmp/leadcrm.dump
docker exec leadcrm-db pg_restore --clean --if-exists --no-owner -U leadcrm -d leadcrm /tmp/leadcrm.dump
```

Restoring over the live database replaces everything in it with the backup. Take a fresh backup first
(Run workflow), and only do it when the live data is really lost or broken.
