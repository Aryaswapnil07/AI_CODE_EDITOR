# Database Backup & Restore Procedure

AetherCode uses Prisma with SQLite / LibSQL (`prisma/dev.db` locally, or `/tmp/aethercode.db` synced to private Vercel Blob `aethercode/state.db` in serverless deployments, or a remote `libsql://` / Turso URL when configured).

## 1. Automated Backups

- **Local / Self-Hosted SQLite**: Run `npm run backup:db` (or schedule via cron / GitHub Actions / Windows Task Scheduler).
  - Creates a timestamped copy in `backups/aethercode-YYYY-MM-DD_HH-MM-SS.db` plus a `.sha256` checksum sidecar.
  - Retains the newest 14 snapshots automatically.
- **Production Vercel Blob (`aethercode/state.db`)**:
  - Enable Vercel Blob versioning/snapshots or copy `aethercode/state.db` daily into `aethercode/backups/state-YYYY-MM-DD.db` via a scheduled Vercel Cron or CI job using `@vercel/blob`.
- **Managed LibSQL / Turso (`libsql://`)**:
  - Enable automated point-in-time recovery (PITR) / daily snapshots in your database provider dashboard.

## 2. Restore Procedure (Verified Checklist)

1. **Freeze writes / Maintenance mode**: Temporarily pause incoming writes or isolate traffic before overwriting state.
2. **Verify backup integrity**:
   - Check the `.sha256` checksum against the `.db` file (`sha256sum -c backups/<file>.db.sha256` or `Get-FileHash` in PowerShell).
3. **Inspect schema & row counts in a temporary copy**:
   - Copy the backup to a temporary path (`restore-check.db`) and open read-only (`sqlite3 restore-check.db "SELECT COUNT(*) FROM User; SELECT COUNT(*) FROM Project;"`) to confirm valid tables and expected records.
4. **Restore target database**:
   - **Local**: Copy the verified snapshot over `prisma/dev.db` (`Copy-Item backups/<file>.db prisma/dev.db`), then run `npx prisma generate` and start the app cleanly.
   - **Vercel Blob**: Upload the verified snapshot cleanly to `aethercode/state.db` (keeping `access: "private"`, `allowOverwrite: true`) using the Blob dashboard or CLI, then hit `/api/health` to confirm `ok: true`.
5. **Post-restore verification**:
   - Call `GET /api/health` (`200 OK`).
   - Sign in with a test account, verify workspaces load, and inspect logs for zero schema mismatch errors.
