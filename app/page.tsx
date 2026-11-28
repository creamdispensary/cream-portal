import Link from "next/link";
import CalendarView from "@/components/CalendarView";
import ClockPanel from "@/components/ClockPanel";
import Flash from "@/components/Flash";
import NoticePopup from "@/components/NoticePopup";
import TimeOffQueue from "@/components/TimeOffQueue";
import ConfirmButton from "@/components/ConfirmButton";
import TimeOffForm from "@/components/TimeOffForm";
import { getCurrentUser, isManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { describeShifts } from "@/lib/shifts";
import { entryMinutes } from "@/lib/payroll";
import { fmtDateLong, fmtDateTime, fmtDuration, fmtHours, fmtTime, payPeriodFor, rangeBoundsUtc, shiftPayPeriod, toNYDate, todayNY } from "@/lib/time";
import { requestCancel } from "./actions";
import { checkLongShifts } from "@/lib/alerts";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: { pp?: string; error?: string; ok?: string } }) {
  const user = await getCurrentUser();
  const today = todayNY();
  const now = new Date();
  if (user) await checkLongShifts(now); // cheap safety net in addition to the cron route

  const notices = user ? await prisma.notification.findMany({ where: { userId: user.id, seenAt: null }, orderBy: { createdAt: "asc" } }) : [];
  let clock: React.ReactNode = (
    <p>Staff: <Link href="/login">sign in</Link> to clock in or out, see your hours, and request time off.</p>
  );
  let timeOff: React.ReactNode = <p className="muted">Sign in to request time off.</p>;

  if (user) {
    const offset = Math.min(0, Number(searchParams.pp ?? 0) || 0);
    const period = shiftPayPeriod(payPeriodFor(today), offset);
    const [from, to] = rangeBoundsUtc(period.start, period.end);
    const [open, entries, requests] = await Promise.all([
      prisma.timeEntry.findFirst({ where: { userId: user.id, clockOut: null }, orderBy: { clockIn: "desc" } }),
      prisma.timeEntry.findMany({ where: { userId: user.id, clockIn: { gte: from, lt: to } }, orderBy: { clockIn: "desc" } }),
      prisma.timeOffRequest.findMany({ where: { userId: user.id }, include: { days: { orderBy: { date: "asc" } } }, orderBy: { submittedAt: "desc" }, take: 10 }),
    ]);
    const total = entries.reduce((a, e) => a + entryMinutes(e, now), 0);

    clock = (
      <>
        <ClockPanel sinceISO={open?.clockIn.toISOString() ?? null} sinceLabel={open ? fmtDateTime(open.clockIn) : null} />
        <h3 style={{ marginTop: "1.4rem" }}>My hours: pay period {fmtDateLong(period.start)} to {fmtDateLong(period.end)}</h3>
        <p className="row" style={{ gap: ".6rem" }}>
          <Link className="btn ghost" href={`/?pp=${offset - 1}`}>‹ Earlier</Link>
          {offset < 0 && <Link className="btn ghost" href={`/?pp=${offset + 1}`}>Later ›</Link>}
          {offset < 0 && <Link className="btn ghost" href="/">Current</Link>}
        </p>
        <table>
          <thead><tr><th>Date</th><th>In</th><th>Out</th><th className="num">Hours</th></tr></thead>
          <tbody>
            {entries.length === 0 && <tr><td colSpan={4} className="muted">No shifts in this pay period.</td></tr>}
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{fmtDateLong(toNYDate(e.clockIn))}</td>
                <td>{fmtTime(e.clockIn)}</td>
                <td>{e.clockOut ? fmtTime(e.clockOut) : <em>on the clock</em>}</td>
                <td className="num">{fmtHours(entryMinutes(e, now))} <span className="muted">({fmtDuration(entryMinutes(e, now))})</span></td>
              </tr>
            ))}
            <tr className="total"><td colSpan={3}>Total this pay period</td><td className="num">{fmtHours(total)}</td></tr>
          </tbody>
        </table>
      </>
    );

    timeOff = (
      <>
        <TimeOffForm today={today} minDate={today} ptoEnabled={user.ptoEnabled} />
        <h3 style={{ marginTop: "1.4rem" }}>My requests</h3>
        {requests.length === 0 ? <p className="muted">No requests yet.</p> : (
          <table>
            <thead><tr><th>Submitted</th><th>Days</th><th>Status</th><th>Manager comments</th><th></th></tr></thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>{fmtDateTime(r.submittedAt)}</td>
                  <td>{r.days.map((d) => <div key={d.id}>{fmtDateLong(d.date)} · {describeShifts(d.shift)}{user.ptoEnabled ? (d.usePto ? " · PTO" : "") : ""}</div>)}</td>
                  <td><span className={`badge ${r.status}`}>{r.status === "PENDING" ? "Pending" : r.status === "APPROVED" ? "Approved" : r.status === "CANCELLED" ? "Cancelled" : "Denied"}</span>
                    {r.cancelStatus === "PENDING" && <div><span className="badge PENDING">Cancellation pending</span></div>}
                    {r.cancelStatus === "DENIED" && r.status !== "CANCELLED" && <div className="muted">Cancellation denied{r.cancelComments ? `: ${r.cancelComments}` : ""}</div>}</td>
                  <td>{r.managerComments || "-"}</td>
                  <td>{(r.status === "PENDING" || r.status === "APPROVED") && r.cancelStatus !== "PENDING" && (
                    <form action={requestCancel}>
                      <input type="hidden" name="id" value={r.id} />
                      <ConfirmButton className="ghost" message="Are you sure you want to cancel this request? Your managers will need to approve the cancellation.">Cancel request</ConfirmButton>
                    </form>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  }

  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <NoticePopup notices={notices.map((n: { id: string; title: string; body: string; createdAt: Date }) => ({ id: n.id, title: n.title, body: n.body, when: fmtDateTime(n.createdAt) }))} />
      {user && isManager(user) && <TimeOffQueue me={user} returnTo="/" />}
      {!(user && user.payType === "SALARY") && <><section className="card"><h2>Time Clock</h2>{clock}</section>
      <hr className="sep" /></>}
      <section className="card"><h2>Request Time Off</h2>{timeOff}</section>
      <hr className="sep" />
      <section className="card"><h2>Cream Calendar</h2><CalendarView today={today} /></section>
    </>
  );
}
