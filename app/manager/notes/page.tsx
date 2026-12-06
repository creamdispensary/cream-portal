import Flash from "@/components/Flash";
import Icon from "@/components/Icon";
import NoteForm from "@/components/NoteForm";
import { requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fmtDateLong, todayNY } from "@/lib/time";
import ConfirmButton from "@/components/ConfirmButton";
import { deleteNoteToFile, retryManualNote } from "../actions";

export const dynamic = "force-dynamic";

export default async function Notes({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const me = await requireManager();
  const [users, notes] = await Promise.all([
    prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, name: true, jobTitle: true, active: true } }),
    prisma.noteToFile.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2><Icon name="pencil" size={22} />New Note To File</h2>
        <p className="muted">Creates a PDF and saves it in Google Drive under HR &amp; Employee Records &gt; Employees - Active &gt; (the employee) &gt; Note To Files.</p>
        <NoteForm users={users} manager={me.name} today={todayNY()} />
      </section>
      <hr className="sep" />
      <section className="card">
        <h2><Icon name="list" size={22} />Notes created here</h2>
        {notes.length === 0 ? <p>No notes yet.</p> : (
          <table>
            <thead><tr><th>Note date</th><th>Employee</th><th>Incident</th><th>Manager</th><th>Drive</th><th /><th /></tr></thead>
            <tbody>
              {notes.map((n) => (
                <tr key={n.id}>
                  <td>{fmtDateLong(n.noteDate)}</td><td><b>{n.employeeName}</b>{n.position ? <div className="muted">{n.position}</div> : null}</td>
                  <td>{fmtDateLong(n.incidentDate)}</td><td>{n.managerName}</td>
                  <td>{n.driveStatus === "SAVED" ? "Saved" : <form action={retryManualNote}><input type="hidden" name="id" value={n.id} /><span className="muted">Not saved yet. </span><button className="ghost">Retry</button></form>}</td>
                  <td><a href={`/manager/notes/${n.id}`} target="_blank" rel="noreferrer">Open PDF</a></td>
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
