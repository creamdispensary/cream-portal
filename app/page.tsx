import Link from "next/link";
import CalendarView from "@/components/CalendarView";
import ClockPanel from "@/components/ClockPanel";
import Flash from "@/components/Flash";
import NoticePopup from "@/components/NoticePopup";
import TimeOffQueue from "@/components/TimeOffQueue";
import ConfirmButton from "@/components/ConfirmButton";
import TimeOffForm from "@/components/TimeOffForm";
import { getCurrentUser, isManager } from "@/lib/auth";
import { avatarSrc } from "@/lib/avatarList";
import { checkClockIn } from "@/lib/clockGate";
import { prisma } from "@/lib/db";
import { describeShifts } from "@/lib/shifts";
import { entryMinutes } from "@/lib/payroll";
import { fmtDateLong, fmtDateTime, fmtDuration, fmtHours, fmtTime, payPeriodFor, rangeBoundsUtc, shiftPayPeriod, toNYDate, todayNY } from "@/lib/time";
import { requestCancel } from "./actions";
import { checkLongShifts } from "@/lib/alerts";
import { checkOverstays } from "@/lib/shiftAlerts";
import Icon from "@/components/Icon";
import SwapsCard from "@/components/SwapsCard";
import SwapQueue from "@/components/SwapQueue";
import MessageBanner from "@/components/MessageBanner";
import { bannerFor } from "@/lib/messages";

export const dynamic = "force-dynamic";

function nyHour() {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(new Date())) % 24;
}
function greeting() { const h = nyHour(); return h < 12 ? "Rise and shine" : h < 17 ? "Good afternoon" : "Good evening"; }

export default async function Home({ searchParams }: { searchParams: { pp?: string; error?: string; ok?: string } }) {
  const user = await getCurrentUser();
  const today = todayNY();
  const now = new Date();
  if (user) { await checkLongShifts(now); await checkOverstays(now).catch(() => {}); } // cheap safety net in addition to the monitor and cron route

  const banner = user ? await bannerFor(user.id) : [];
  const notices = user ? await prisma.notification.findMany({ where: { userId: user.id, seenAt: null }, orderBy: { createdAt: "asc" } }) : [];
  let clock: React.ReactNode = (
    <p>Staff: <Link href="/login">sign in</Link> to clock in or out, see your hours, and request time off.</p>
  );
  let timeOff: React.ReactNode = <p className="muted">Sign in to request time off.</p>;

  if (user) {
    const offset = Math.min(0, Number(searchParams.pp ?? 0) || 0);
    const period = shiftPayPeriod(payPeriodFor(today), offset);
    const [from, to] = rangeBoundsUtc(period.start, period.end);
    const [open, entries, requests, sickMarks] = await Promise.all([
      prisma.timeEntry.findFirst({ where: { userId: user.id, clockOut: null }, orderBy: { clockIn: "desc" } }),
      prisma.timeEntry.findMany({ where: { userId: user.id, clockIn: { gte: from, lt: to } }, orderBy: { clockIn: "desc" } }),
      prisma.timeOffRequest.findMany({ where: { userId: user.id }, include: { days: { orderBy: { date: "asc" } } }, orderBy: { submittedAt: "desc" }, take: 10 }),
      prisma.sickLog.findMany({ where: { userId: user.id, kind: "SICK", date: { gte: period.start, lte: period.end } }, orderBy: { date: "desc" } }),
    ]);
    const sickMin = Math.round(sickMarks.reduce((a: number, x: { hours: number }) => a + x.hours, 0) * 60);
    const total = entries.reduce((a, e) => a + entryMinutes(e, now), 0) + sickMin;

    clock = (
      <>
        <ClockPanel sinceISO={open?.clockIn.toISOString() ?? null} sinceLabel={open ? fmtDateTime(open.clockIn) : null} blocked={(await checkClockIn()).message} />
        <h3 style={{ marginTop: "1.4rem" }}><Icon name="chart" size={20} />My hours: pay period {fmtDateLong(period.start)} to {fmtDateLong(period.end)}</h3>
        <p className="row" style={{ gap: ".6rem" }}>
          <Link className="btn ghost" href={`/?pp=${offset - 1}`}><Icon name="left" size={18} />Earlier</Link>
          {offset < 0 && <Link className="btn ghost" href={`/?pp=${offset + 1}`}>Later<Icon name="right" size={18} className="r" /></Link>}
          {offset < 0 && <Link className="btn ghost" href="/"><Icon name="clock" size={18} />This pay period</Link>}
        </p>
        <table>
          <thead><tr><th>Date</th><th>In</th><th>Out</th><th className="num">Hours</th></tr></thead>
          <tbody>
            {entries.length === 0 && sickMarks.length === 0 && <tr><td colSpan={4} className="muted">No shifts yet this pay period.</td></tr>}
            {sickMarks.map((x: { id: string; date: string; hours: number }) => (
              <tr key={x.id}><td>{fmtDateLong(x.date)}</td><td colSpan={2}><b>Sick time (paid)</b></td><td className="num">{fmtHours(Math.round(x.hours * 60))} <span className="muted">({fmtDuration(Math.round(x.hours * 60))})</span></td></tr>
            ))}
            {entries.map((e) => (
              <tr key={e.id}>
                <td>{fmtDateLong(toNYDate(e.clockIn))}</td>
                <td>{fmtTime(e.clockIn)}</td>
                <td>{e.clockOut ? fmtTime(e.clockOut) : <em>on the clock</em>}</td>
                <td className="num">{fmtHours(entryMinutes(e, now))} <span className="muted">({fmtDuration(entryMinutes(e, now))})</span></td>
              </tr>
            ))}
            <tr className="total"><td colSpan={3}>Total this pay period{sickMarks.length > 0 ? " (worked + sick)" : ""}</td><td className="num">{fmtHours(total)}</td></tr>
          </tbody>
        </table>
      </>
    );

    timeOff = (
      <>
        <TimeOffForm today={today} minDate={today} ptoEnabled={user.ptoEnabled} />
        <h3 style={{ marginTop: "1.4rem" }}><Icon name="list" size={20} />My requests</h3>
        {requests.length === 0 ? <p className="muted">Nothing here yet. Your time-off requests will show up here.</p> : (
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
      {user && <MessageBanner messages={banner.map((m) => ({ id: m.id, body: m.body, author: m.author, when: fmtDateTime(m.createdAt) }))} />}
      {user && (
        <div className="hello">
          {avatarSrc(user) ? <img className="hello-avatar" src={avatarSrc(user)!} alt="" /> : <span className="badge-star" aria-hidden><Icon name="star" size={34} /></span>}
          <div>
            <h1>{greeting()}, {user.name.split(" ")[0]}!</h1>
            <p>Here's everything you need for today. Let's do this.</p>
          </div>
        </div>
      )}
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <NoticePopup notices={notices.map((n: { id: string; title: string; body: string; createdAt: Date }) => ({ id: n.id, title: n.title, body: n.body, when: fmtDateTime(n.createdAt) }))} />
      {user && isManager(user) && <TimeOffQueue me={user} returnTo="/" />}
      {user && isManager(user) && <SwapQueue returnTo="/" />}
      {!(user && user.payType === "SALARY") && <><section className="card"><h2><Icon name="clock" size={22} />Time Clock</h2>{clock}</section>
      <hr className="sep" /></>}
      {user && <SwapsCard userId={user.id} />}
      <section className="card"><h2><Icon name="palm" size={22} />Request Time Off</h2>{timeOff}</section>
      <hr className="sep" />
      <section className="card"><h2><Icon name="calendar" size={22} />Cream Calendar</h2><CalendarView today={today} /></section>
    </>
  );
}
