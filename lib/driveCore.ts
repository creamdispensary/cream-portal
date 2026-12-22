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

/** HR records live in their own tree, separate from the portal's data folder. */
export const HR_FOLDERS = {
  root: "HR & Employee Records",
  active: "Employees - Active",
  terminated: "Employees - Terminated",
  notes: "Note To Files",
} as const;
export type EmployeeStatus = "active" | "terminated";

/** The folder name for one employee ("John Walker"). Characters Drive or Windows dislike become dashes. */
export const employeeFolderName = (name: string) => name.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim() || "Unknown employee";

/** Human-readable path of an employee's Note To Files folder. */
export const employeeNotesPath = (name: string, status: EmployeeStatus = "active") =>
  `${HR_FOLDERS.root}/${status === "active" ? HR_FOLDERS.active : HR_FOLDERS.terminated}/${employeeFolderName(name)}/${HR_FOLDERS.notes}`;

/** Folder (inside the portal's main Drive folder) that holds a copy of every uploaded schedule PDF. */
export const SCHEDULES_FOLDER = "Schedules";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"];

/** "Sept 14-20 (2026)", "Mar 30-Apr 5 (2026)", "Sept 30-Oct 6 (2024)" for a Monday-to-Sunday (or longer) range. Dates are YYYY-MM-DD. */
export function scheduleFileName(start: string, end: string): string {
  const [y1, m1, d1] = start.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  const year = y1 === y2 ? String(y1) : `${y1}-${y2}`;
  const range = y1 === y2 && m1 === m2 ? `${MONTHS[m1 - 1]} ${d1}-${d2}` : `${MONTHS[m1 - 1]} ${d1}-${MONTHS[m2 - 1]} ${d2}`;
  return `${range} (${year}).pdf`;
}

/** Files page: who may see a path. Right now every Manager and Admin sees everything; this is the one place to restrict a folder again. */
export const canSeeDrivePath = (_names: string[], _admin: boolean) => true; // every Manager and Admin can see the whole Drive, HR & Employee Records included

export function fmtFileSize(bytes: number | string | undefined | null): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || bytes === undefined || bytes === null || bytes === "") return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** How a Drive file is served: Google Docs/Sheets/Slides are exported, everything else is passed through. */
export function exportPlan(mime: string, name: string): { exportMime?: string; mime: string; filename: string } {
  const exp: Record<string, [string, string]> = {
    "application/vnd.google-apps.document": ["application/pdf", ".pdf"],
    "application/vnd.google-apps.presentation": ["application/pdf", ".pdf"],
    "application/vnd.google-apps.spreadsheet": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"],
    "application/vnd.google-apps.drawing": ["application/pdf", ".pdf"],
  };
  const e = exp[mime];
  if (e) return { exportMime: e[0], mime: e[0], filename: name.toLowerCase().endsWith(e[1]) ? name : name + e[1] };
  return { mime, filename: name };
}

/** Only these are shown in the browser tab; anything else (html, svg, scripts) is always downloaded. */
export const inlineSafe = (mime: string) => mime === "application/pdf" || /^image\/(png|jpe?g|gif|webp)$/.test(mime) || mime === "text/plain";

/** Names the portal looks up by name in Drive; renaming them would make it create duplicates. */
export const PORTAL_NAMES = new Set<string>([
  "Master Data", "Backups", "Daily Excel Copies", "Database (for restore)", "Schedules",
  HR_FOLDERS.root, HR_FOLDERS.active, HR_FOLDERS.terminated, HR_FOLDERS.notes, "CREAM Master Data.xlsx",
]);
export const isPortalName = (name: string) => PORTAL_NAMES.has(name);

/** Cleans a name typed for a file/folder; returns null if it is empty or too long. */
export function cleanDriveName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return n && n.length <= 200 ? n : null;
}
export const MAX_UPLOAD_BYTES = 150 * 1024 * 1024;

/** True if this item may not be moved or deleted from the Files page (the portal depends on its name/place). */
export const isProtected = (name: string, id: string, env: Record<string, string | undefined> = process.env) => isPortalName(name) || env.DRIVE_FOLDER_ID === id;

export type FileKind = "folder" | "pdf" | "image" | "sheet" | "doc" | "other";
/** Rough type of a Drive item, for the icon view. */
export function fileKind(mime: string, name: string): FileKind {
  const n = name.toLowerCase();
  if (mime === "application/vnd.google-apps.folder") return "folder";
  if (mime === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (mime.startsWith("image/")) return "image";
  if (mime.includes("spreadsheet") || mime === "text/csv" || /\.(xlsx?|csv)$/.test(n)) return "sheet";
  if (mime.includes("document") || mime.includes("word") || mime === "text/plain" || /\.(docx?|txt)$/.test(n)) return "doc";
  return "other";
}
export const FILE_KIND_LABEL: Record<FileKind, string> = { folder: "Folder", pdf: "PDF", image: "Image", sheet: "Spreadsheet", doc: "Document", other: "File" };
