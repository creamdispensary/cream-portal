import { copyFile, mkdir, readdir, stat, statfs, unlink, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "./db";
import { backupName, pruneList } from "./backupPlan";
import { clearAlert, DATA_DIR, raiseAlert } from "./sentinel";
import { saveExcelToDisk, EXPORT_DIR } from "./excel";
import { dumpDatabase } from "./dbDump";
import { dailyName, dbName, DRIVE_FOLDERS, driveConfigured, MASTER_NAME } from "./driveCore";
import { KEEP_DEFAULT, syncToDrive, type DriveItem } from "./drive";
import { readFile } from "fs/promises";
import { todayNY } from "./time";
import { runShiftAlerts } from "./shiftAlerts";

const BACKUP_DIR = process.env.BACKUP_DIR || path.join(DATA_DIR, "backups");
const BACKUP_EVERY_MIN = Number(process.env.BACKUP_EVERY_MIN ?? 60);
const EXCEL_EVERY_MIN = Number(process.env.EXCEL_EVERY_MIN ?? 60);
const isSqlite = () => (process.env.DATABASE_URL ?? "").startsWith("file:");

export async function setStatus(key: string, value: string) {
  await prisma.systemStatus.upsert({ where: { key }, create: { key, value }, update: { value } });
}
export async function getStatus(key: string) {
  return (await prisma.systemStatus.findUnique({ where: { key } }))?.value ?? null;
}

/** Writes a consistent snapshot with SQLite's VACUUM INTO, copies it to the optional second location, and prunes old ones. */
export async function runBackup(): Promise<{ file: string; bytes: number }> {
  if (!isSqlite()) throw new Error("Automatic file backups are for the SQLite database. In production use your host's managed Postgres backups.");
  await mkdir(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, backupName(new Date()));
  await prisma.$executeRawUnsafe(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const bytes = (await stat(file)).size;
  if (bytes < 1024) throw new Error(`Backup file looks empty (${bytes} bytes).`);
  const second = process.env.BACKUP_COPY_DIR;
  if (second) {
    await mkdir(second, { recursive: true });
    await copyFile(file, path.join(second, path.basename(file)));
  }
  for (const dir of [BACKUP_DIR, ...(second ? [second] : [])]) {
    for (const old of pruneList(await readdir(dir))) await unlink(path.join(dir, old)).catch(() => {});
  }
  await setStatus("lastBackup", JSON.stringify({ at: new Date().toISOString(), file: path.basename(file), bytes }));
  return { file, bytes };
}

export async function runExcel() {
  const r = await saveExcelToDisk();
  await setStatus("lastExcel", JSON.stringify({ at: new Date().toISOString(), file: path.basename(r.file), bytes: r.bytes }));
  return r;
}

/**
 * Keeps the Google Drive folder tidy:
 *   Master Data/            one file, "CREAM Master Data.xlsx", replaced in place every hour
 *   Backups/Daily Excel Copies/   one dated copy per day (newest 30 kept)
 *   Backups/Database (for restore)/ one full database dump per day (newest 60 kept)
 */
export async function runDrive() {
  const now = new Date();
  const day = todayNY(now);
  const latest = await readFile(path.join(EXPORT_DIR, "cream-data-latest.xlsx"));
  const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const prev = await getStatus("lastDrive");
  const lastDay = prev ? (JSON.parse(prev).day as string) : "";
  const oldLayout = !prev || JSON.parse(prev).layout !== 2; // first run with the folder layout also makes today's backups
  const items: DriveItem[] = [{ folder: DRIVE_FOLDERS.master, name: MASTER_NAME, data: latest, mime: xlsx }];
  let dump = "";
  if (lastDay !== day || oldLayout) {
    items.push({ folder: DRIVE_FOLDERS.daily, name: dailyName(day), data: latest, mime: xlsx });
    const d = await dumpDatabase(now);
    items.push({ folder: DRIVE_FOLDERS.db, name: dbName(day), data: d.buf, mime: "application/gzip" });
    dump = ` + today's backups (database ${d.rows} rows)`;
  }
  const counts = await syncToDrive(items, KEEP_DEFAULT);
  const dailyN = counts[DRIVE_FOLDERS.daily];
  const dbN = counts[DRIVE_FOLDERS.db];
  await setStatus("lastDrive", JSON.stringify({ at: now.toISOString(), layout: 2, day, note: `master file updated${dump}${dailyN !== undefined ? `; ${dailyN} daily copies, ${dbN ?? "?"} database copies kept` : ""}` }));
}

async function check(key: string, title: string, fn: () => Promise<string | null>) {
  try {
    const problem = await fn();
    if (problem) { await raiseAlert({ key, title, detail: problem }); return false; }
    await clearAlert(key, title);
    return true;
  } catch (e) {
    await raiseAlert({ key, title, detail: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

let ticks = 0;

/** One health pass. Returns true only if everything passed. */
export async function tick(): Promise<boolean> {
  ticks += 1;
  const results: boolean[] = [];

  // the database accepts a write and gives it back
  results.push(await check("db-write", "Database is not saving data", async () => {
    const v = new Date().toISOString();
    await setStatus("heartbeat", v);
    return (await getStatus("heartbeat")) === v ? null : "Wrote a test value but could not read it back.";
  }));

  // the journal folder is writable
  results.push(await check("journal-write", "Cannot write the punch journal", async () => {
    await mkdir(DATA_DIR, { recursive: true });
    await writeFile(path.join(DATA_DIR, ".probe"), String(Date.now()));
    return null;
  }));

  // disk space
  results.push(await check("disk-space", "Disk is almost full", async () => {
    const s = await statfs(DATA_DIR);
    const freeMb = (s.bavail * s.bsize) / 1048576;
    return freeMb < 500 ? `Only ${Math.round(freeMb)} MB free where the data is stored.` : null;
  }));

  // database file integrity, every 30 minutes (and at start-up)
  if (isSqlite() && (ticks === 1 || ticks % 30 === 0)) {
    results.push(await check("db-integrity", "Database integrity check failed", async () => {
      const rows = (await prisma.$queryRawUnsafe("PRAGMA quick_check")) as { quick_check: string }[];
      const out = rows.map((r) => r.quick_check).join("; ");
      return out === "ok" ? null : `SQLite reports: ${out.slice(0, 500)}`;
    }));
  }

  // backups: make one when due, and complain if they have stopped
  if (isSqlite()) {
    results.push(await check("backup", "Automatic backup is not working", async () => {
      const last = await getStatus("lastBackup");
      const lastAt = last ? new Date(JSON.parse(last).at).getTime() : 0;
      if (Date.now() - lastAt >= BACKUP_EVERY_MIN * 60_000) await runBackup();
      return null;
    }));
  }

  // Excel copy of the important data: rebuilt on a schedule, and the owner is alerted if it stops working
  results.push(await check("excel-export", "Automatic Excel save is not working", async () => {
    const last = await getStatus("lastExcel");
    const lastAt = last ? new Date(JSON.parse(last).at).getTime() : 0;
    if (Date.now() - lastAt >= EXCEL_EVERY_MIN * 60_000) await runExcel();
    return null;
  }));

  // Google Drive copy: after each Excel save; retried every 5 minutes if it fails, and the owner is alerted
  if (driveConfigured()) {
    results.push(await check("drive-upload", "Google Drive copy is not working", async () => {
      const [ex, dr, tr] = await Promise.all([getStatus("lastExcel"), getStatus("lastDrive"), getStatus("lastDriveTry")]);
      const excelAt = ex ? new Date(JSON.parse(ex).at).getTime() : 0;
      const driveAt = dr ? new Date(JSON.parse(dr).at).getTime() : 0;
      const tryAt = tr ? Number(tr) : 0;
      if (excelAt && excelAt > driveAt && Date.now() - tryAt >= 5 * 60_000) {
        await setStatus("lastDriveTry", String(Date.now()));
        await runDrive();
      }
      return null;
    }));
  }

  // shift alerts: still clocked in 4h after the shift, and the 8am "no break" question
  results.push(await check("shift-alerts", "Shift alerts are not working", async () => { await runShiftAlerts(); return null; }));

  const ok = results.every(Boolean);
  const hc = process.env.HEALTHCHECKS_URL;
  if (hc) {
    // dead-man's switch: if these pings STOP (server down, computer asleep, internet out) the service alerts you
    fetch(ok ? hc : `${hc.replace(/\/$/, "")}/fail`, { signal: AbortSignal.timeout(8000) }).catch(() => {});
  }
  if (ok) await setStatus("lastOkTick", new Date().toISOString()).catch(() => {});
  return ok;
}

const g = globalThis as unknown as { __creamMonitor?: boolean };
export function startMonitor() {
  if (g.__creamMonitor) return; // only once, even with hot reload
  g.__creamMonitor = true;
  setTimeout(() => void tick(), 5000);
  setInterval(() => void tick(), 60_000);
}
