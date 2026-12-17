import ConfirmButton from "./ConfirmButton";
import Icon from "./Icon";
import { prisma } from "@/lib/db";
import { OPEN_SWAP, SWAP_STATUS_LABEL } from "@/lib/swapCore";
import { answerSwapAction, cancelSwapAction } from "@/app/actions";

/** Home page: swap requests waiting on me, and the ones I asked for. Hidden when there is nothing to show. */
export default async function SwapsCard({ userId }: { userId: string }) {
  const [incoming, mine] = await Promise.all([
    prisma.shiftSwap.findMany({ where: { partnerId: userId, status: "PENDING_PARTNER" }, include: { requester: true }, orderBy: { createdAt: "asc" } }),
    prisma.shiftSwap.findMany({ where: { requesterId: userId, OR: [{ status: { in: OPEN_SWAP } }, { createdAt: { gte: new Date(Date.now() - 14 * 86400000) } }] }, include: { partner: true }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  if (incoming.length === 0 && mine.length === 0) return null;
  return (
    <>
      <section className="card">
        <h2><Icon name="users" size={22} />Shift swaps and pick-ups</h2>
        {incoming.length > 0 && (
          <>
            <h3>Asking you</h3>
            {incoming.map((s) => (
              <form key={s.id} action={answerSwapAction} className="row" style={{ alignItems: "center", gap: 12, marginBottom: ".6rem" }}>
                <input type="hidden" name="id" value={s.id} />
                {s.kind === "PICKUP"
                  ? <span><b>{s.requester.name}</b> would like to take your shift <b>{s.theirDesc}</b> and is not giving one back.{s.note ? ` “${s.note}”` : ""}</span>
                  : <span><b>{s.requester.name}</b> wants to swap: you work <b>{s.myDesc}</b>, they work <b>{s.theirDesc}</b>.{s.note ? ` “${s.note}”` : ""}</span>}
                <button name="answer" value="accept"><Icon name="check" size={16} />Accept</button>
                <ConfirmButton className="ghost" name="answer" value="decline" message="Decline this swap request?">Decline</ConfirmButton>
              </form>
            ))}
          </>
        )}
        {mine.length > 0 && (
          <>
            <h3>Your requests</h3>
            <table>
              <thead><tr><th>With</th><th>You give</th><th>You get</th><th>Status</th><th /></tr></thead>
              <tbody>
                {mine.map((s) => (
                  <tr key={s.id}>
                    <td>{s.partner.name}</td><td>{s.kind === "PICKUP" ? "Nothing (you take the shift)" : s.myDesc}</td><td>{s.theirDesc}</td>
                    <td>{SWAP_STATUS_LABEL[s.status] ?? s.status}{s.managerComments ? ` — ${s.managerComments}` : ""}</td>
                    <td>{OPEN_SWAP.includes(s.status) && (
                      <form action={cancelSwapAction}><input type="hidden" name="id" value={s.id} />
                        <ConfirmButton className="ghost" message="Cancel this swap request?">Cancel</ConfirmButton></form>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
      <hr className="sep" />
    </>
  );
}
