import Flash from "@/components/Flash";
import Icon from "@/components/Icon";
import NoteForm from "@/components/NoteForm";
import { requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fmtDateLong, todayNY } from "@/lib/time";
import ConfirmButton from "@/components/ConfirmButton";
import SignedUpload from "@/components/SignedUpload";
import { warningLabel } from "@/lib/noteToFileCore";
import { deleteNoteToFile, retryManualNote } from "../actions";

export const dynamic = "force-dynamic";

export default async function Notes({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const me = await requireManager();
  const [users, notes] = await Promise.all([
    prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, name: true, jobTitle: true, active: true } }),
    prisma.noteToFile.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  // each employee's earlier warnings, used to pre-fill "Previous warnings" on a new one
  const history: Record<string, string> = {};
  for (const n of [...notes].filter((x) => x.warningType).sort((a, b) => a.noteDate.localeCompare(b.noteDate))) {
    history[n.userId] = (history[n.userId] ? history[n.userId] + "\n" : "") + `${fmtDateLong(n.noteDate)}: ${warningLabel(n.warningType)} - ${n.policy}`;
  }
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2><Icon name="pencil" size={22} />New Note To File or Warning</h2>
        <p className="muted">Creates a PDF and saves it in Google Drive under HR &amp; Employee Records &gt; Employees - Active &gt; (the employee) &gt; Note To Files.</p>
        <p className="muted">For a warning, choose its type below. It uses one standard form; print the PDF, have it signed, then upload the signed copy here.</p>
        <NoteForm users={users} manager={me.name} today={todayNY()} history={history} />
      </section>
      <hr className="sep" />
      <section className="card">
        <h2><Icon name="list" size={22} />Notes and warnings created here</h2>
        {notes.length === 0 ? <p>No notes yet.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Employee</th><th>Incident</th><th>Manager</th><th>Drive</th><th /><th /></tr></thead>
            <tbody>
              {notes.map((n) => (
                <tr key={n.id}>
                  <td>{fmtDateLong(n.noteDate)}</td><td>{warningLabel(n.warningType) || "Note"}{n.warningType ? <div className="muted">{n.signedFile ? "Signed copy saved" : "Awaiting signed copy"}</div> : null}</td><td><b>{n.employeeName}</b>{n.position ? <div className="muted">{n.position}</div> : null}</td>
                  <td>{fmtDateLong(n.incidentDate)}</td><td>{n.managerName}</td>
                  <td>{n.driveStatus === "SAVED" ? "Saved" : <form action={retryManualNote}><input type="hidden" name="id" value={n.id} /><span className="muted">Not saved yet. </span><button className="ghost">Retry</button></form>}</td>
                  <td><a href={`/manager/notes/${n.id}`} target="_blank" rel="noreferrer">{n.warningType ? "Open / print PDF" : "Open PDF"}</a>{n.warningType && !n.signedFile ? <div><SignedUpload id={n.id} /></div> : null}</td>
                  <td><form action={deleteNoteToFile}><input type="hidden" name="id" value={n.id} /><ConfirmButton message={`Delete the Note To File for ${n.employeeName} (incident ${n.incidentDate})? This removes it from this list and moves its PDF in Google Drive to the Drive Trash (recoverable there for 30 days).`}>Delete</ConfirmButton></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
