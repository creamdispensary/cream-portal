import { checkLongShifts } from "@/lib/alerts";
import { runShiftAlerts } from "@/lib/shiftAlerts";
import SwapQueue from "@/components/SwapQueue";
import { prisma } from "@/lib/db";
import { entryMinutes } from "@/lib/payroll";
import { fmtDateTime, fmtDuration } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const now = new Date();
  await checkLongShifts(now);
  await runShiftAlerts(now).catch(() => {});
  const [open, emails] = await Promise.all([
    prisma.timeEntry.findMany({ where: { clockOut: null }, include: { user: true }, orderBy: { clockIn: "asc" } }),
    prisma.emailLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  return (
    <>
      <SwapQueue returnTo="/manager" />
      <section className="card">
        <h2>Clocked in right now</h2>
        {open.length === 0 ? <p className="muted">Nobody is clocked in.</p> : (
          <table><thead><tr><th>Employee</th><th>Since</th><th>Elapsed</th></tr></thead>
            <tbody>{open.map((e) => { const m = entryMinutes(e, now); return <tr key={e.id}><td>{e.user.name}</td><td>{fmtDateTime(e.clockIn)}</td><td>{fmtDuration(m)} {m >= 600 && <span className="badge DENIED">10h+</span>}</td></tr>; })}</tbody></table>
        )}
      </section>
      <section className="card">
        <h2>Recent emails</h2>
        <p className="muted">Status LOGGED means Microsoft 365 isn't connected yet, so the email was recorded but not delivered.</p>
        <table><thead><tr><th>When</th><th>To</th><th>Subject</th><th>Status</th></tr></thead>
          <tbody>{emails.map((e) => <tr key={e.id}><td>{fmtDateTime(e.createdAt)}</td><td>{e.to}</td><td>{e.subject}</td><td>{e.status}{e.error && <div className="muted">{e.error}</div>}</td></tr>)}</tbody></table>
      </section>
    </>
  );
}
