import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const MAX_RETAINED_BACKUPS = 14;

function resolveLocalSqlitePath() {
  const raw = process.env.DATABASE_URL?.trim() || "file:./prisma/dev.db";
  if (!raw.startsWith("file:")) {
    throw new Error(
      `scripts/backup-db.mjs supports local SQLite file: URLs (got ${raw.split(":")[0]}:). Use Turso/provider snapshots for remote DBs.`
    );
  }
  const relOrAbs = raw.slice("file:".length);
  return resolve(process.cwd(), relOrAbs);
}

function main() {
  const sourcePath = resolveLocalSqlitePath();
  if (!existsSync(sourcePath)) {
    throw new Error(`SQLite database file not found at ${sourcePath}`);
  }

  const backupDir = resolve(process.cwd(), "backups");
  mkdirSync(backupDir, { recursive: true });

  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
  const destName = `aethercode-${stamp}.db`;
  const destPath = join(backupDir, destName);

  copyFileSync(sourcePath, destPath);
  const bytes = readFileSync(destPath);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(`${destPath}.sha256`, `${sha256}  ${destName}\n`, "utf8");

  const dbBackups = readdirSync(backupDir)
    .filter((f) => f.endsWith(".db"))
    .sort();
  while (dbBackups.length > MAX_RETAINED_BACKUPS) {
    const oldest = dbBackups.shift();
    if (!oldest) break;
    const oldDb = join(backupDir, oldest);
    const oldSha = `${oldDb}.sha256`;
    unlinkSync(oldDb);
    if (existsSync(oldSha)) unlinkSync(oldSha);
  }

  console.log(
    JSON.stringify({
      ok: true,
      backupFile: `backups/${destName}`,
      bytes: bytes.length,
      sha256,
    })
  );
}

main();
