import { classifyLegacy, DAILY_PREFIX, DB_PREFIX, DRIVE_FOLDERS, multipartBody, pruneByDate, q } from "./driveCore";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
let tokenCache: { token: string; exp: number } | null = null;
let rootCache: string | null = null;
const folderCache = new Map<string, string>(); // "Backups/Daily Excel Copies" -> folder id

async function accessToken(): Promise<string> {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, refresh_token: process.env.GOOGLE_REFRESH_TOKEN!, grant_type: "refresh_token" }),
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description ?? j.error ?? r.status}. If this says invalid_grant, the Google connection must be set up again (npm run drive-auth).`);
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

async function call(url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`Google Drive said ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r;
}
const json = async <T>(url: string, init?: RequestInit) => (await (await call(url, init)).json()) as T;

/** The top CREAM folder (DRIVE_FOLDER_ID, or a folder found/created by name). */
async function rootId(): Promise<string> {
  if (process.env.DRIVE_FOLDER_ID) return process.env.DRIVE_FOLDER_ID;
  if (rootCache) return rootCache;
  const name = process.env.DRIVE_FOLDER_NAME || "CREAM Portal Data";
  const list = await json<{ files: { id: string }[] }>(`${API}/files?q=${encodeURIComponent(`name='${q(name)}' and mimeType='${FOLDER_MIME}' and trashed=false`)}&fields=files(id)&spaces=drive`);
  if (list.files[0]) return (rootCache = list.files[0].id);
  const made = await json<{ id: string }>(`${API}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER_MIME }) });
  return (rootCache = made.id);
}

/** Finds or creates a (possibly nested) folder such as "Backups/Daily Excel Copies" under the top folder. */
async function ensureFolder(path: string): Promise<string> {
  const hit = folderCache.get(path);
  if (hit) return hit;
  let parent = await rootId();
  let walked = "";
  for (const part of path.split("/")) {
    walked = walked ? `${walked}/${part}` : part;
    const cached = folderCache.get(walked);
    if (cached) { parent = cached; continue; }
    const found = await json<{ files: { id: string }[] }>(`${API}/files?q=${encodeURIComponent(`name='${q(part)}' and mimeType='${FOLDER_MIME}' and '${parent}' in parents and trashed=false`)}&fields=files(id)`);
    const id = found.files[0]?.id ?? (await json<{ id: string }>(`${API}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: part, mimeType: FOLDER_MIME, parents: [parent] }) })).id;
    folderCache.set(walked, id);
    parent = id;
  }
  return parent;
}

async function listIn(parent: string): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  let page = "";
  do {
    const j = await json<{ files: { id: string; name: string }[]; nextPageToken?: string }>(`${API}/files?q=${encodeURIComponent(`'${parent}' in parents and trashed=false and mimeType!='${FOLDER_MIME}'`)}&fields=nextPageToken,files(id,name)&pageSize=200${page ? `&pageToken=${page}` : ""}`);
    out.push(...j.files);
    page = j.nextPageToken ?? "";
  } while (page);
  return out;
}

/** Create the file in that folder, or replace its contents if a file with the same name is already there. */
async function putFile(parent: string, name: string, data: Buffer, mime: string, existing: { id: string; name: string }[]): Promise<void> {
  const have = existing.find((f) => f.name === name);
  if (have) {
    await call(`${UPLOAD}/files/${have.id}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": mime }, body: data });
  } else {
    const boundary = `cream${Date.now()}`;
    await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: multipartBody(boundary, { name, parents: [parent] }, data, mime) });
  }
}

/** One-time tidy: loose files from the first version go into the right folder (or are trashed if replaced by the master). */
async function tidyLegacy(): Promise<number> {
  const root = await rootId();
  let moved = 0;
  for (const f of await listIn(root)) {
    const kind = classifyLegacy(f.name);
    if (!kind) continue;
    if (kind === "latest") {
      await call(`${API}/files/${f.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
    } else {
      const dest = await ensureFolder(kind === "daily" ? DRIVE_FOLDERS.daily : DRIVE_FOLDERS.db);
      await call(`${API}/files/${f.id}?addParents=${dest}&removeParents=${root}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
    }
    moved++;
  }
  return moved;
}

export type DriveItem = { folder: string; name: string; data: Buffer; mime: string };
export type DriveKeep = { folder: string; prefix: string; n: number };

/**
 * Uploads each file into its folder (replacing a same-named file), tidies old loose files, then deletes dated copies
 * beyond the keep limits. Returns how many files each folder holds afterwards.
 */
export async function syncToDrive(items: DriveItem[], keep: DriveKeep[]): Promise<Record<string, number>> {
  try {
    await tidyLegacy();
    const counts: Record<string, number> = {};
    for (const folder of [...new Set(items.map((i) => i.folder))]) {
      const id = await ensureFolder(folder);
      const existing = await listIn(id);
      for (const it of items.filter((i) => i.folder === folder)) await putFile(id, it.name, it.data, it.mime, existing);
    }
    for (const folder of [...new Set([...items.map((i) => i.folder), ...keep.map((k) => k.folder)])]) {
      const id = await ensureFolder(folder);
      const after = await listIn(id);
      for (const k of keep.filter((x) => x.folder === folder)) {
        for (const old of pruneByDate(after, k.prefix, k.n)) await call(`${API}/files/${old.id}`, { method: "DELETE" }).catch(() => {});
      }
      counts[folder] = after.length;
    }
    return counts;
  } catch (e) {
    folderCache.clear(); // a folder may have been deleted or renamed in Drive; look everything up again next time
    throw e;
  }
}

export const KEEP_DEFAULT: DriveKeep[] = [
  { folder: DRIVE_FOLDERS.daily, prefix: DAILY_PREFIX, n: 30 },
  { folder: DRIVE_FOLDERS.daily, prefix: "cream-data-", n: 30 },
  { folder: DRIVE_FOLDERS.db, prefix: DB_PREFIX, n: 60 },
  { folder: DRIVE_FOLDERS.db, prefix: "cream-db-", n: 60 },
];

/** Saves one file into a folder path under the CREAM Drive folder (creating the folders), replacing a same-named file. */
export async function putToDrive(folder: string, name: string, data: Buffer, mime: string): Promise<void> {
  try {
    const id = await ensureFolder(folder);
    await putFile(id, name, data, mime, await listIn(id));
  } catch (e) {
    folderCache.clear();
    throw e;
  }
}
