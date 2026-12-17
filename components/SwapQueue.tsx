import ConfirmButton from "./ConfirmButton";
import Icon from "./Icon";
import { prisma } from "@/lib/db";
import { swapWarningsFor } from "@/lib/swaps";
import { fmtDateTime } from "@/lib/time";
import { decideSwapAction } from "@/app/manager/actions";

/** Shift swaps both employees agreed to, waiting for any manager. Shown on the manager's Home and Overview. Hidden when empty. */
export default async function SwapQueue({ returnTo }: { returnTo: string }) {
  const waiting = await prisma.shiftSwap.findMany({ where: { status: "PENDING_MANAGER" }, include: { requester: true, partner: true }, orderBy: { createdAt: "asc" } });
  if (waiting.length === 0) return null;
  const warnings = await Promise.all(waiting.map((s) => swapWarningsFor(s).catch(() => [] as string[])));
  return (
    <>
      <section className="card">
        <h2><Icon name="users" size={22} />Shift swaps and pick-ups waiting for approval ({waiting.length})</h2>
        <p className="muted">Both employees agreed. Any manager or admin can decide. Approving moves the shift(s) on the calendar.</p>
        {waiting.map((s, n) => (
          <form key={s.id} action={decideSwapAction} style={{ display: "grid", gap: 6, marginBottom: "1rem" }}>
            <input type="hidden" name="id" value={s.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <div>{s.kind === "PICKUP" ? <><b>{s.requester.name}</b> takes <b>{s.theirDesc}</b> from <b>{s.partner.name}</b> <span className="muted">(pick-up, nothing in return)</span></> : <><b>{s.requester.name}</b> gives <b>{s.myDesc}</b><br /><b>{s.partner.name}</b> gives <b>{s.theirDesc}</b></>}{s.note ? <span className="muted"> · “{s.note}”</span> : null}</div>
            <div className="muted">Asked {fmtDateTime(s.createdAt)}</div>
            {warnings[n]?.length ? <div style={{ color: "#C92A27", fontWeight: 600 }}>⚠ {warnings[n].join(" ")}</div> : null}
            <input name="comment" placeholder="Comment (optional)" maxLength={300} />
            <span style={{ display: "inline-flex", gap: 8 }}>
              <button name="answer" value="approve"><Icon name="check" size={16} />Approve</button>
              <ConfirmButton className="danger" name="answer" value="deny" message="Deny this swap? Both employees are told and the schedule stays as it is."><Icon name="x" size={16} />Deny</ConfirmButton>
            </span>
          </form>
        ))}
      </section>
      <hr className="sep" />
    </>
  );
}
