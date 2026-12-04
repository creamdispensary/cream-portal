/** Pure helpers for the Google Drive copy (no network, so they can be unit tested). */
export function multipartBody(boundary: string, metadata: object, data: Buffer, mime: string): Buffer {
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`;
  return Buffer.concat([Buffer.from(head), data, Buffer.from(`\r\n--${boundary}--`)]);
}

/** Dated copies to delete, keeping the newest `keep` (names must contain a YYYY-MM-DD date). */
export function pruneByDate<T extends { name: string }>(files: T[], prefix: string, keep: number): T[] {
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\d{4}-\\d{2}-\\d{2}\\.`);
  const dated = files.filter((f) => re.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
  return dated.slice(0, Math.max(0, dated.length - keep));
}

export const driveConfigured = (env: Record<string, string | undefined> = process.env) =>
  Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);

/** Escape a value for a Drive search query. */
export const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/** Where things live inside the CREAM Drive folder. */
export const DRIVE_FOLDERS = {
  master: "Master Data",
  daily: "Backups/Daily Excel Copies",
  db: "Backups/Database (for restore)",
} as const;
export const MASTER_NAME = "CREAM Master Data.xlsx";
export const dailyName = (day: string) => `CREAM Master Data - ${day}.xlsx`;
export const dbName = (day: string) => `CREAM Database - ${day}.json.gz`;
export const DAILY_PREFIX = "CREAM Master Data - ";
export const DB_PREFIX = "CREAM Database - ";

/** Files from the first version of the Drive copy that were dropped loose in the top folder. */
export function classifyLegacy(name: string): "latest" | "daily" | "db" | null {
  if (name === "cream-data-latest.xlsx") return "latest";
  if (/^cream-data-\d{4}-\d{2}-\d{2}\.xlsx$/.test(name)) return "daily";
  if (/^cream-db-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(name)) return "db";
  return null;
}
