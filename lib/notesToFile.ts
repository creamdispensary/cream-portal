import { prisma } from "./db";
import { putEmployeeNote } from "./drive";
import { driveConfigured } from "./driveCore";
import { manualNoteFileName, manualNotePdf, type ManualNote } from "./noteToFileCore";
import { nyParts, pad } from "./time";

type Row = ManualNote & { id: string; createdAt: Date };

/** The PDF and file name for a saved note (same bytes every time, so it can be downloaded or retried). */
export function noteFileFor(n: Row) {
  const p = nyParts(n.createdAt);
  return { pdf: manualNotePdf(n), file: manualNoteFileName(n.incidentDate, n.noteDate, `${pad(p.h)}${pad(p.min)}${pad(p.s)}`, n.warningType ?? "") };
}

/** Saves the note's PDF into the employee's "Note To Files" Drive folder and records whether that worked. */
export async function saveManualNoteToDrive(id: string): Promise<{ ok: boolean; message: string }> {
  const n = await prisma.noteToFile.findUnique({ where: { id } });
  if (!n) return { ok: false, message: "That note no longer exists." };
  if (!driveConfigured()) {
    await prisma.noteToFile.update({ where: { id }, data: { driveStatus: "FAILED", driveError: "Google Drive is not connected yet." } });
    return { ok: false, message: "The note was saved in the portal, but Google Drive is not connected yet. You can download it, and retry saving to Drive later." };
  }
  try {
    const { pdf, file } = noteFileFor(n);
    const folder = await putEmployeeNote(n.employeeName, file, pdf, "application/pdf");
    await prisma.noteToFile.update({ where: { id }, data: { driveStatus: "SAVED", driveError: "", driveFile: `${folder}/${file}` } });
    return { ok: true, message: `Saved in Drive: ${folder}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await prisma.noteToFile.update({ where: { id }, data: { driveStatus: "FAILED", driveError: msg.slice(0, 300) } });
    return { ok: false, message: `The note was saved in the portal, but not to Drive yet (${msg.slice(0, 120)}). It will be retried automatically.` };
  }
}

/** Notes that failed to reach Drive are retried by the background check. */
export async function retryManualNotes(): Promise<number> {
  const bad = await prisma.noteToFile.findMany({ where: { driveStatus: { not: "SAVED" } }, take: 10 });
  for (const b of bad) await saveManualNoteToDrive(b.id);
  return bad.length;
}
