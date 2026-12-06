import Flash from "@/components/Flash";
import ConfirmButton from "@/components/ConfirmButton";
import Icon from "@/components/Icon";
import { decideBreakCheck, retryBreakNote } from "../actions";
import { prisma } from "@/lib/db";
import { driveConfigured } from "@/lib/driveCore";
import { fmtDateLong, fmtDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;

export default async function Breaks({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const [pending, decided] = await Promise.all([
    prisma.breakCheck.findMany({ where: { status: "PENDING", alertedAt: { not: null } }, include: { user: true }, orderBy: { date: "asc" } }),
    prisma.breakCheck.findMany({ where: { status: { not: "PENDING" } }, include: { user: true }, orderBy: { decidedAt: "desc" }, take: 40 }),
  ]);
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2><Icon name="bell" size={22} />Needs your answer</h2>
        <p className="muted">Each morning at 8am you are asked about anyone who was scheduled 6+ hours the day before and did not clock out for a break of at least 20 minutes. If you choose &ldquo;Not approved&rdquo;, a Note To File is created right away and saved in Google Drive under HR &amp; Employee Records &gt; Employees - Active &gt; (the employee) &gt; Note To Files{driveConfigured() ? "" : " (Google Drive is not connected yet, so notes cannot be saved there until it is)"}.</p>
        {pending.length === 0 ? <p>Nothing waiting. Everyone who needed a break took one, or it was approved.</p> : (
          <table>
            <thead><tr><th>Employee</th><th>Shift day</th><th>Scheduled</th><th>Punches</th><th>Is it approved that they took no break?</th></tr></thead>
            <tbody>
              {pending.map((b) => (
                <tr key={b.id}>
                  <td><b>{b.user.name}</b></td><td>{fmtDateLong(b.date)}</td><td>{hm(b.scheduledMin)}</td><td>{b.detail}</td>
                  <td>
                    <form action={decideBreakCheck} style={{ display: "inline-flex", gap: 8 }}>
                      <input type="hidden" name="id" value={b.id} />
                      <button name="answer" value="yes"><Icon name="check" size={16} />Approved</button>
                      <ConfirmButton className="danger" name="answer" value="no" message={`Not approved: this creates a Note To File for ${b.user.name} and saves it in Google Drive. Continue?`}><Icon name="x" size={16} />Not approved</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card">
        <h2>Answered</h2>
        {decided.length === 0 ? <p className="muted">Nothing yet.</p> : (
          <table>
            <thead><tr><th>Employee</th><th>Shift day</th><th>Answer</th><th>By</th><th>Note To File</th></tr></thead>
            <tbody>
              {decided.map((b) => (
                <tr key={b.id}>
                  <td>{b.user.name}</td><td>{fmtDateLong(b.date)}</td>
                  <td><span className={`badge ${b.status === "APPROVED" ? "APPROVED" : "DENIED"}`}>{b.status === "APPROVED" ? "Approved" : "Not approved"}</span></td>
                  <td>{b.decidedByName}{b.decidedAt && <div className="muted">{fmtDateTime(b.decidedAt)}</div>}</td>
                  <td>
                    {b.status === "DENIED" && (
                      <>
                        {b.noteStatus === "SAVED" ? <div>Saved in Drive: {b.noteFile}</div> : (
                          <div>Not in Drive yet{b.noteError ? ` (${b.noteError})` : ""}. Retries automatically.
                            <form action={retryBreakNote}><input type="hidden" name="id" value={b.id} /><button className="ghost">Retry now</button></form></div>
                        )}
                        <a href={`/manager/breaks/note/${b.id}`} target="_blank">Open PDF</a>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
