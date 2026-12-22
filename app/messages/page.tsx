import Flash from "@/components/Flash";
import Icon from "@/components/Icon";
import MessageComposer from "@/components/MessageComposer";
import ConfirmButton from "@/components/ConfirmButton";
import { requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { messageRows } from "@/lib/messages";
import { audienceLabel } from "@/lib/messagesCore";
import { fmtDateTime } from "@/lib/time";
import { cancelScheduledMessage, postScheduledNow, takeDownMessage } from "../manager/actions";

export const dynamic = "force-dynamic";

export default async function Messages({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireManager();
  const [users, rows] = await Promise.all([
    prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, name: true, active: true } }),
    messageRows(),
  ]);
  const names = new Map<string, string>(users.map((u: { id: string; name: string }) => [u.id, u.name] as [string, string]));
  const staff = users.filter((u: { active: boolean }) => u.active).map((u: { id: string; name: string }) => ({ id: u.id, name: u.name }));
  const now = new Date();
  const scheduled = rows.filter((r) => !r.takenDownAt && r.postAt && r.postAt > now).sort((a, b) => a.postAt!.getTime() - b.postAt!.getTime());
  const live = rows.filter((r) => !r.takenDownAt && !(r.postAt && r.postAt > now));
  const past = rows.filter((r) => r.takenDownAt);
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2><Icon name="megaphone" size={22} />Post a message</h2>
        <p className="muted">It appears as a banner at the top of the dashboard for the people you choose, and stays there until they press Got it or you take it down.</p>
        <MessageComposer staff={staff} />
      </section>
      {scheduled.length > 0 && (
        <section className="card">
          <h2><Icon name="clock" size={22} />Scheduled</h2>
          <p className="muted">These are not showing yet. Each one appears on its own at the time shown (Eastern).</p>
          {scheduled.map((m) => (
            <div className="msg-live" key={m.id}>
              <div className="msg-live-body">{m.body}</div>
              <div className="msg-live-meta">
                <span className="badge PENDING">Posts {fmtDateTime(m.postAt!)}</span>
                <span>To: <b>{audienceLabel(m.audience, names)}</b></span>
                <span>Scheduled by {m.authorName}</span>
                <form action={postScheduledNow}><input type="hidden" name="id" value={m.id} /><button className="ghost">Post now</button></form>
                <form action={cancelScheduledMessage}><input type="hidden" name="id" value={m.id} /><ConfirmButton className="ghost" message="Cancel this scheduled message? It will not be posted.">Cancel</ConfirmButton></form>
              </div>
            </div>
          ))}
        </section>
      )}
      <section className="card">
        <h2><Icon name="eye" size={22} />On their screens now</h2>
        {live.length === 0 ? <p className="muted">Nothing is live. Employees see no banner.</p> : live.map((m) => (
          <div className="msg-live" key={m.id}>
            <div className="msg-live-body">{m.body}</div>
            <div className="msg-live-meta">
              <span className="badge APPROVED">Live</span>
              <span>To: <b>{audienceLabel(m.audience, names)}</b></span>
              <span>Posted by {m.authorName} · {fmtDateTime(m.postAt ?? m.createdAt)}</span>
              <span>Got it: <b>{m.gotIt} of {m.recipients}</b></span>
              <form action={takeDownMessage}><input type="hidden" name="id" value={m.id} /><ConfirmButton className="ghost" message="Take this message down? It disappears from everyone's dashboard.">Take down</ConfirmButton></form>
            </div>
          </div>
        ))}
      </section>
      <section className="card">
        <h2><Icon name="list" size={22} />History</h2>
        {past.length === 0 ? <p className="muted">Messages you take down show up here.</p> : (
          <table>
            <thead><tr><th>Message</th><th>To</th><th>Posted</th><th>Got it</th><th>Taken down</th></tr></thead>
            <tbody>
              {past.map((m) => (
                <tr key={m.id}>
                  <td>{m.body.length > 90 ? `${m.body.slice(0, 90)}…` : m.body}</td>
                  <td>{audienceLabel(m.audience, names)}</td>
                  <td>{fmtDateTime(m.postAt ?? m.createdAt)}<div className="muted">{m.authorName}</div></td>
                  <td>{m.gotIt} of {m.recipients}</td>
                  <td>{m.takenDownAt ? fmtDateTime(m.takenDownAt) : ""}<div className="muted">{m.takenDownBy}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
