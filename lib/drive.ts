import { multipartBody, pruneByDate, q } from "./driveCore";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
let tokenCache: { token: string; exp: number } | null = null;
let folderCache: string | null = null;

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

async function folderId(): Promise<string> {
  if (process.env.DRIVE_FOLDER_ID) return process.env.DRIVE_FOLDER_ID;
  if (folderCache) return folderCache;
  const name = process.env.DRIVE_FOLDER_NAME || "CREAM Portal Data";
  const list = (await (await call(`${API}/files?q=${encodeURIComponent(`name='${q(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)}&fields=files(id)&spaces=drive`)).json()) as { files: { id: string }[] };
  if (list.files[0]) return (folderCache = list.files[0].id);
  const made = (await (await call(`${API}/files?fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" }) })).json()) as { id: string };
  return (folderCache = made.id);
}

async function listFolder(): Promise<{ id: string; name: string }[]> {
  const parent = await folderId();
  const out: { id: string; name: string }[] = [];
  let page = "";
  do {
    const j = (await (await call(`${API}/files?q=${encodeURIComponent(`'${parent}' in parents and trashed=false`)}&fields=nextPageToken,files(id,name)&pageSize=200${page ? `&pageToken=${page}` : ""}`)).json()) as { files: { id: string; name: string }[]; nextPageToken?: string };
    out.push(...j.files);
    page = j.nextPageToken ?? "";
  } while (page);
  return out;
}

/** Create the file in the Drive folder, or replace its contents if a file with that name is already there. */
export async function putFile(name: string, data: Buffer, mime: string, existing?: { id: string; name: string }[]): Promise<void> {
  const parent = await folderId();
  const have = (existing ?? (await listFolder())).find((f) => f.name === name);
  if (have) {
    await call(`${UPLOAD}/files/${have.id}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": mime }, body: data });
  } else {
    const boundary = `cream${Date.now()}`;
    await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: multipartBody(boundary, { name, parents: [parent] }, data, mime) });
  }
}

/** Upload a batch, then delete dated copies older than the keep limits. Returns the number of files in the folder afterwards. */
export async function syncToDrive(files: { name: string; data: Buffer; mime: string }[], keep: { prefix: string; n: number }[]): Promise<number> {
  const existing = await listFolder();
  for (const f of files) await putFile(f.name, f.data, f.mime, existing);
  const after = await listFolder();
  for (const k of keep) for (const old of pruneByDate(after, k.prefix, k.n)) await call(`${API}/files/${old.id}`, { method: "DELETE" }).catch(() => {});
  return after.length;
}
