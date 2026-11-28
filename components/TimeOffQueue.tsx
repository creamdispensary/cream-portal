import { decideCancel, decideRequest } from "@/app/manager/actions";
import { isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { describeShifts } from "@/lib/shifts";
import { fmtDateLong, fmtDateTime, toNYDate } from "@/lib/time";

type Me = { id: string; name: string; role: string };

/** Pending time-off requests and cancellation requests, with decision forms for admins. */
export default async function TimeOffQueue({ me, returnTo }: { me: Me; returnTo: string }) {
  const admin = isAdmin(me as never);
  const all = await prisma.timeOffRequest.findMany({
    where: { OR: [{ status: "PENDING" }, { cancelStatus: "PENDING" }] },
    include: { user: true, days: { orderBy: { date: "asc" } } },
    orderBy: { submittedAt: "desc" },
  });
  type R = (typeof all)[number];
  const cancels = all.filter((r: R) => r.cancelStatus === "PENDING");
  const pending = all.filter((r: R) => r.status === "PENDING" && r.cancelStatus !== "PENDING");
  const days = (r: R) => r.days.map((d) => `${fmtDateLong(d.date)} · ${describeShifts(d.shift)}${r.user.ptoEnabled ? (d.usePto ? " · PTO" : " · no PTO") : ""}${d.note ? ` (${d.note})` : ""}`);

  return (
    <>
      {cancels.length > 0 && (
        <section className="card">
          <h2>Cancellation requests ({cancels.length})</h2>
          {!admin && <p className="muted">Only the main admin can approve or deny. You can see everything.</p>}
          {cancels.map((r: R) => (
            <div key={r.id} className="card" style={{ background: "#fffdf7" }}>
              <strong>{r.user.name}</strong> wants to cancel this {r.status === "APPROVED" ? "approved" : "pending"} request <span className="badge PENDING">Cancellation pending</span>
              <ul>{days(r).map((x) => <li key={x}>{x}</li>)}</ul>
              <p className="muted">Asked {r.cancelRequestedAt ? fmtDateTime(r.cancelRequestedAt) : ""}</p>
              {admin && (
                <form action={decideCancel}>
                  <input type="hidden" name="id" value={r.id} /><input type="hidden" name="returnTo" value={returnTo} />
                  <div className="row">
                    <div><label>Cancel it?</label>
                      <label className="inline"><input type="radio" name="decision" value="APPROVED" required /> Yes, cancel</label>{" "}
                      <label className="inline"><input type="radio" name="decision" value="DENIED" /> No, keep it</label></div>
                    <div><label>Comments (optional)</label><input name="comments" maxLength={2000} /></div>
                  </div>
                  <p><button>Submit &amp; email employee</button></p>
                </form>
              )}
            </div>
          ))}
        </section>
      )}
      <section className="card">
        <h2>Time-off requests ({pending.length} pending)</h2>
        {!admin && <p className="muted">Only the main admin can approve or deny. You can see everything.</p>}
        {pending.length === 0 && <p className="muted">Nothing waiting. <a href="/manager/time-off">See all decisions</a></p>}
        {pending.map((r: R) => (
          <div key={r.id} className="card" style={{ background: "#fffdf7" }}>
            <strong>{r.user.name}</strong> <span className="badge PENDING">Pending</span>
            <ul>{days(r).map((x) => <li key={x}>{x}</li>)}</ul>
            <p><strong>Reason:</strong> {r.reason}<br />
              <strong>2+ weeks in advance:</strong> {r.twoWeeksAdvance ? "Yes" : "No"} · <strong>Submitted:</strong> {fmtDateTime(r.submittedAt)}<br />
              <strong>Signed:</strong> {r.employeeSignature} ({fmtDateTime(r.signedAt)})</p>
            {admin && (
              <form action={decideRequest}>
                <input type="hidden" name="id" value={r.id} /><input type="hidden" name="returnTo" value={returnTo} />
                <div className="row">
                  <div><label>Date received</label><input type="date" name="dateReceived" defaultValue={toNYDate(r.submittedAt)} required /></div>
                  <div><label>Manager</label><input value={me.name} readOnly /></div>
                  <div><label>Approved?</label>
                    <label className="inline"><input type="radio" name="decision" value="APPROVED" required /> Yes</label>{" "}
                    <label className="inline"><input type="radio" name="decision" value="DENIED" /> No</label></div>
                  <div><label>Signature (type your name)</label><input name="signature" required /></div>
                </div>
                <label>Comments (optional)</label><textarea name="comments" maxLength={2000} />
                <p><button>Submit decision &amp; email employee</button></p>
              </form>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
