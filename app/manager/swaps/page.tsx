import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import Icon from "@/components/Icon";
import { prisma } from "@/lib/db";
import { SWAP_STATUS_LABEL } from "@/lib/swapCore";
import { fmtDateTime } from "@/lib/time";
import { swapWarningsFor } from "@/lib/swaps";
import { decideSwapAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Swaps({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const [waiting, early, history] = await Promise.all([
    prisma.shiftSwap.findMany({ where: { status: "PENDING_MANAGER" }, include: { requester: true, partner: true }, orderBy: { createdAt: "asc" } }),
    prisma.shiftSwap.findMany({ where: { status: "PENDING_PARTNER" }, include: { requester: true, partner: true }, orderBy: { createdAt: "asc" } }),
    prisma.shiftSwap.findMany({ where: { status: { in: ["APPROVED", "DENIED", "DECLINED", "CANCELLED"] } }, include: { requester: true, partner: true }, orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  const warnings = await Promise.all(waiting.map((s) => swapWarningsFor(s).catch(() => [] as string[])));
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2><Icon name="users" size={22} />Swaps and pick-ups waiting for a manager</h2>
        <p className="muted">Both employees have agreed. Any manager or admin can approve. Approving moves the two shifts on the calendar, and hours and reports follow. Everyone is emailed.</p>
        {waiting.length === 0 ? <p>Nothing waiting.</p> : (
          <table>
            <thead><tr><th>Asked</th><th>Employee</th><th>Gives</th><th>Employee</th><th>Gives</th><th>Decision</th></tr></thead>
            <tbody>
              {waiting.map((s, n) => (
                <tr key={s.id}>
                  <td>{fmtDateTime(s.createdAt)}</td>
                  <td><b>{s.requester.name}</b></td><td>{s.kind === "PICKUP" ? <span className="muted">Nothing (pick-up)</span> : s.myDesc}</td>
                  <td><b>{s.partner.name}</b></td><td>{s.theirDesc}{s.note ? <div className="muted">“{s.note}”</div> : null}{warnings[n]?.length ? <div style={{ color: "var(--red, #C92A27)", fontWeight: 600 }}>⚠ {warnings[n].join(" ")}</div> : null}</td>
                  <td>
                    <form action={decideSwapAction} style={{ display: "grid", gap: 6 }}>
                      <input type="hidden" name="id" value={s.id} />
                      <input name="comment" placeholder="Comment (optional)" maxLength={300} />
                      <span style={{ display: "inline-flex", gap: 8 }}>
                        <button name="answer" value="approve"><Icon name="check" size={16} />Approve</button>
                        <ConfirmButton className="danger" name="answer" value="deny" message="Deny this swap? Both employees are told and the schedule stays as it is."><Icon name="x" size={16} />Deny</ConfirmButton>
                      </span>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <hr className="sep" />
      {early.length > 0 && (
        <>
          <section className="card">
            <h2><Icon name="hourglass" size={22} />Waiting for the other employee</h2>
            <ul>{early.map((s) => <li key={s.id}>{s.kind === "PICKUP" ? `${s.requester.name} asked to take ${s.partner.name}'s shift: ${s.theirDesc}` : `${s.requester.name} asked ${s.partner.name}: ${s.myDesc} for ${s.theirDesc}`}</li>)}</ul>
          </section>
          <hr className="sep" />
        </>
      )}
      <section className="card">
        <h2><Icon name="list" size={22} />History</h2>
        {history.length === 0 ? <p>No swaps yet.</p> : (
          <table>
            <thead><tr><th>Asked</th><th>Swap</th><th>Result</th><th>Decided by</th></tr></thead>
            <tbody>
              {history.map((s) => (
                <tr key={s.id}>
                  <td>{fmtDateTime(s.createdAt)}</td>
                  <td>{s.kind === "PICKUP" ? `${s.requester.name} takes ${s.theirDesc} from ${s.partner.name} (pick-up)` : `${s.requester.name} gives ${s.myDesc}; ${s.partner.name} gives ${s.theirDesc}`}</td>
                  <td>{SWAP_STATUS_LABEL[s.status] ?? s.status}{s.managerComments ? ` — ${s.managerComments}` : ""}</td>
                  <td>{s.decidedByName}{s.decidedAt ? ` · ${fmtDateTime(s.decidedAt)}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
