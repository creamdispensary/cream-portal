import { classifyLegacy, DAILY_PREFIX, DB_PREFIX, DRIVE_FOLDERS, employeeFolderName, HR_FOLDERS, multipartBody, pruneByDate, q, type EmployeeStatus } from "./driveCore";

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

/* ---------- HR & Employee Records ---------- */
type DriveFile = { id: string; name: string; mimeType?: string };
const hrCache: { hr?: string; active?: string; terminated?: string } = {};
export const resetDriveCache = () => { tokenCache = null; rootCache = null; folderCache.clear(); delete hrCache.hr; delete hrCache.active; delete hrCache.terminated; };

const patch = (id: string, query: string, body: object = {}) =>
  call(`${API}/files/${id}${query}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const foldersIn = async (parent: string, name?: string) =>
  (await json<{ files: DriveFile[] }>(`${API}/files?q=${encodeURIComponent(`'${parent}' in parents and mimeType='${FOLDER_MIME}' and trashed=false${name ? ` and name='${q(name)}'` : ""}`)}&fields=files(id,name)&pageSize=200`)).files;
const makeFolder = async (name: string, parent?: string) =>
  (await json<{ id: string }>(`${API}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }) })).id;
const ensureChild = async (parent: string, name: string): Promise<{ id: string; created: boolean }> => {
  const hit = (await foldersIn(parent, name))[0];
  return hit ? { id: hit.id, created: false } : { id: await makeFolder(name, parent), created: true };
};
const allIn = async (parent: string) =>
  (await json<{ files: DriveFile[] }>(`${API}/files?q=${encodeURIComponent(`'${parent}' in parents and trashed=false`)}&fields=files(id,name,mimeType)&pageSize=200`)).files;

/** "HR & Employee Records" (HR_FOLDER_ID, or found by name anywhere in Drive, or created in My Drive) and its two employee folders. */
async function hrBase(): Promise<{ hr: string; active: string; terminated: string }> {
  if (hrCache.hr && hrCache.active && hrCache.terminated) return { hr: hrCache.hr, active: hrCache.active, terminated: hrCache.terminated };
  let hr = process.env.HR_FOLDER_ID || "";
  if (!hr) {
    const found = await json<{ files: DriveFile[] }>(`${API}/files?q=${encodeURIComponent(`name='${q(HR_FOLDERS.root)}' and mimeType='${FOLDER_MIME}' and trashed=false`)}&fields=files(id,name)&spaces=drive`);
    hr = found.files[0]?.id ?? (await makeFolder(HR_FOLDERS.root));
  }
  const active = (await ensureChild(hr, HR_FOLDERS.active)).id;
  const terminated = (await ensureChild(hr, HR_FOLDERS.terminated)).id;
  Object.assign(hrCache, { hr, active, terminated });
  return { hr, active, terminated };
}

type Base = Awaited<ReturnType<typeof hrBase>>;
async function findEmployee(base: Base, name: string): Promise<{ id: string; where: EmployeeStatus } | null> {
  const folder = employeeFolderName(name);
  const a = (await foldersIn(base.active, folder))[0];
  if (a) return { id: a.id, where: "active" };
  const t = (await foldersIn(base.terminated, folder))[0];
  return t ? { id: t.id, where: "terminated" } : null;
}

/** Moves everything from one folder into another (merging same-named subfolders), then trashes the emptied folder. */
async function mergeInto(src: string, dest: string): Promise<void> {
  const have = await foldersIn(dest);
  for (const f of await allIn(src)) {
    const twin = f.mimeType === FOLDER_MIME ? have.find((h) => h.name === f.name) : undefined;
    if (twin) await mergeInto(f.id, twin.id);
    else await patch(f.id, `?addParents=${dest}&removeParents=${src}`);
  }
  await patch(src, "", { trashed: true });
}

export type FolderResult = { action: "created" | "verified" | "moved" | "merged" | "none"; renamed: boolean; notesCreated: boolean; path: string };

/**
 * Makes the employee's folder right: HR & Employee Records / Employees - Active (or Terminated) / <name> / Note To Files.
 * An existing folder is reused (and a missing "Note To Files" folder is added); one in the other status folder is moved across.
 * `create: false` (used for terminated people who never had a folder) leaves nothing behind when no folder exists.
 */
export async function syncEmployeeFolder(name: string, want: EmployeeStatus, opts: { oldName?: string; create?: boolean } = {}): Promise<FolderResult> {
  try {
    const base = await hrBase();
    const folder = employeeFolderName(name);
    const wantParent = want === "active" ? base.active : base.terminated;
    const otherParent = want === "active" ? base.terminated : base.active;
    let renamed = false;
    if (opts.oldName && employeeFolderName(opts.oldName) !== folder) {
      const old = await findEmployee(base, opts.oldName);
      if (old && !(await findEmployee(base, name))) { await patch(old.id, "", { name: folder }); renamed = true; }
    }
    const here = (await foldersIn(wantParent, folder))[0];
    const other = (await foldersIn(otherParent, folder))[0];
    let id: string | undefined = here?.id;
    let action: FolderResult["action"] = "verified";
    if (here && other) { await mergeInto(other.id, here.id); action = "merged"; }
    else if (!here && other) { await patch(other.id, `?addParents=${wantParent}&removeParents=${otherParent}`); id = other.id; action = "moved"; }
    else if (!here) {
      if (opts.create === false) return { action: "none", renamed, notesCreated: false, path: "" };
      id = await makeFolder(folder, wantParent); action = "created";
    }
    const notes = await ensureChild(id!, HR_FOLDERS.notes);
    return { action, renamed, notesCreated: notes.created, path: `${HR_FOLDERS.root}/${want === "active" ? HR_FOLDERS.active : HR_FOLDERS.terminated}/${folder}` };
  } catch (e) {
    resetDriveCache();
    throw e;
  }
}

/** Saves a file into the employee's "Note To Files" folder (creating the folder tree if needed). Returns the folder path used. */
export async function putEmployeeNote(name: string, file: string, data: Buffer, mime: string): Promise<string> {
  try {
    let base = await hrBase();
    let found = await findEmployee(base, name);
    if (!found) { await syncEmployeeFolder(name, "active"); base = await hrBase(); found = await findEmployee(base, name); }
    if (!found) throw new Error("The employee folder could not be created in Drive.");
    const notes = await ensureChild(found.id, HR_FOLDERS.notes);
    await putFile(notes.id, file, data, mime, await listIn(notes.id));
    return `${HR_FOLDERS.root}/${found.where === "active" ? HR_FOLDERS.active : HR_FOLDERS.terminated}/${employeeFolderName(name)}/${HR_FOLDERS.notes}`;
  } catch (e) {
    resetDriveCache();
    throw e;
  }
}

/**
 * Moves a note's PDF out of the employee's "Note To Files" folder into Google Drive's Trash (recoverable there for 30 days).
 * Returns "trashed", or "missing" if the file (or folder) is not there any more. Never creates folders.
 */
export async function trashEmployeeNote(name: string, file: string): Promise<"trashed" | "missing"> {
  try {
    const base = await hrBase();
    const found = await findEmployee(base, name);
    if (!found) return "missing";
    const notes = (await foldersIn(found.id, HR_FOLDERS.notes))[0];
    if (!notes) return "missing";
    const hits = (await listIn(notes.id)).filter((f) => f.name === file);
    for (const h of hits) await patch(h.id, "", { trashed: true });
    return hits.length ? "trashed" : "missing";
  } catch (e) {
    resetDriveCache();
    throw e;
  }
}

// ---------- Files page (read-only browsing of the CREAM Drive folder) ----------
export type DriveEntry = { id: string; name: string; mimeType: string; isFolder: boolean; modifiedTime: string | null; size: string | null; owner: string | null; parents: string[] };
const META = "id,name,mimeType,modifiedTime,size,parents,owners(displayName)";
const toEntry = (f: any): DriveEntry => ({ id: f.id, name: f.name, mimeType: f.mimeType, isFolder: f.mimeType === FOLDER_MIME, modifiedTime: f.modifiedTime ?? null, size: f.size ?? null, owner: f.owners?.[0]?.displayName ?? null, parents: f.parents ?? [] });

let myDriveId: string | null = null;
/** Top of the Files page: the whole Google Drive ("My Drive"), or FILES_ROOT_ID if that is set. */
export async function browseRoot(): Promise<string> {
  if (process.env.FILES_ROOT_ID) return process.env.FILES_ROOT_ID;
  if (myDriveId) return myDriveId;
  return (myDriveId = (await json<{ id: string }>(`${API}/files/root?fields=id`)).id);
}
export async function driveEntry(id: string): Promise<DriveEntry | null> {
  if (id !== "root" && !/^[A-Za-z0-9_-]{10,80}$/.test(id)) return null;
  try { return toEntry(await json(`${API}/files/${id}?fields=${META}`)); } catch { return null; }
}
/** Path from the top CREAM folder down to this item ([top, ..., item]); null if it is not inside the top folder. */
export async function drivePath(id: string): Promise<DriveEntry[] | null> {
  const root = await browseRoot();
  const chain: DriveEntry[] = [];
  let cur = await driveEntry(id);
  for (let i = 0; cur && i < 12; i++) {
    chain.unshift(cur);
    if (cur.id === root) return chain;
    cur = cur.parents[0] ? await driveEntry(cur.parents[0]) : null;
  }
  return null;
}
export async function driveList(folderId: string): Promise<DriveEntry[]> {
  const out: DriveEntry[] = [];
  let page = "";
  do {
    const j = await json<{ files: any[]; nextPageToken?: string }>(`${API}/files?q=${encodeURIComponent(`'${folderId}' in parents and trashed=false`)}&fields=nextPageToken,files(${META})&pageSize=200&orderBy=${encodeURIComponent("folder,name_natural")}${page ? `&pageToken=${page}` : ""}`);
    out.push(...j.files.map(toEntry));
    page = j.nextPageToken ?? "";
  } while (page && out.length < 1000);
  return out;
}
/** The file's bytes (Google Docs/Sheets are exported to PDF/XLSX). */
export async function driveDownload(e: DriveEntry, exportMime?: string): Promise<Response> {
  return call(exportMime ? `${API}/files/${e.id}/export?mimeType=${encodeURIComponent(exportMime)}` : `${API}/files/${e.id}?alt=media`);
}

// ---------- Files page: changes (new folder, rename, upload) ----------
export async function driveCreateFolder(parent: string, name: string): Promise<string> {
  const r = await json<{ id: string }>(`${API}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }) });
  return r.id;
}
export async function driveRename(id: string, name: string): Promise<void> {
  await call(`${API}/files/${id}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
}
/** Streams an upload straight to Drive (resumable session), so big phone videos don't sit in memory. */
export async function driveUpload(parent: string, name: string, mime: string, length: number, body: ReadableStream<Uint8Array> | null): Promise<string> {
  if (length === 0 || !body) {
    const r = await json<{ id: string }>(`${API}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, parents: [parent] }) });
    return r.id;
  }
  const init = await call(`${UPLOAD}/files?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(length) },
    body: JSON.stringify({ name, parents: [parent] }),
  });
  const session = init.headers.get("location");
  if (!session) throw new Error("Google Drive did not start the upload");
  const put = await fetch(session, { method: "PUT", headers: { "Content-Type": mime, "Content-Length": String(length) }, body: body as any, duplex: "half", signal: AbortSignal.timeout(10 * 60_000) } as any);
  if (!put.ok) throw new Error(`Google Drive said ${put.status}: ${(await put.text()).slice(0, 200)}`);
  return ((await put.json()) as { id: string }).id;
}

// ---------- Files page: move and delete (delete = Google Drive's trash, restorable for 30 days) ----------
export async function driveMove(id: string, from: string, to: string): Promise<void> {
  await call(`${API}/files/${id}?addParents=${to}&removeParents=${from}&fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
}
export async function driveTrash(id: string): Promise<void> {
  await call(`${API}/files/${id}?fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
}
