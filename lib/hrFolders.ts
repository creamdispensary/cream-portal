import { prisma } from "./db";
import { syncEmployeeFolder, type FolderResult } from "./drive";
import { driveConfigured, HR_FOLDERS } from "./driveCore";

const where = (active: boolean) => (active ? HR_FOLDERS.active : HR_FOLDERS.terminated);

/** One plain-English sentence about what happened in Drive, to add to the on-screen confirmation. */
export function describeFolder(name: string, active: boolean, r: FolderResult): string {
  if (r.action === "none") return "No Drive folder existed for them, so nothing was moved.";
  const place = `${HR_FOLDERS.root} > ${where(active)} > ${name}`;
  const notes = r.notesCreated ? ` (a missing "${HR_FOLDERS.notes}" folder was added)` : "";
  const ren = r.renamed ? " The folder was renamed to match the new name." : "";
  if (r.action === "created") return `Drive folder created: ${place}, with a "${HR_FOLDERS.notes}" folder inside.${ren}`;
  if (r.action === "moved") return `Drive folder moved to ${where(active)}: ${place}.${notes}${ren}`;
  if (r.action === "merged") return `Drive folders combined into ${place}.${notes}${ren}`;
  return `Drive folder already existed and was checked: ${place}${notes}.${ren}`;
}

/** Keeps the employee's Drive folder in step with their status. Never throws: a Drive problem is reported, not fatal. */
export async function syncOne(name: string, active: boolean, opts: { oldName?: string; create?: boolean } = {}): Promise<{ ok: boolean; message: string }> {
  if (!driveConfigured()) return { ok: false, message: "Google Drive is not connected yet, so no folder was changed. Use \"Sync Drive folders\" on this page once it is." };
  try {
    return { ok: true, message: describeFolder(name, active, await syncEmployeeFolder(name, active ? "active" : "terminated", opts)) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, message: `The Drive folder could not be updated (${msg.slice(0, 120)}). Use "Sync Drive folders" on the Employees page to fix it.` };
  }
}

/** Safety net: every active employee gets the full folder structure; terminated employees' existing folders are moved across. */
export async function syncAll(): Promise<{ ok: boolean; message: string }> {
  if (!driveConfigured()) return { ok: false, message: "Google Drive is not connected yet." };
  const users = await prisma.user.findMany({ orderBy: { name: "asc" } });
  const counts = { created: 0, checked: 0, moved: 0, failed: 0 };
  let firstError = "";
  for (const u of users) {
    try {
      const r = await syncEmployeeFolder(u.name, u.active ? "active" : "terminated", { create: u.active });
      if (r.action === "created") counts.created++; else if (r.action === "moved" || r.action === "merged") counts.moved++; else if (r.action === "verified") counts.checked++;
    } catch (e) {
      counts.failed++;
      firstError ||= e instanceof Error ? e.message.slice(0, 120) : String(e);
    }
  }
  const text = `Drive folders: ${counts.created} created, ${counts.checked} already correct, ${counts.moved} moved to the right status folder${counts.failed ? `, ${counts.failed} failed (${firstError})` : ""}.`;
  return { ok: counts.failed === 0, message: text };
}
