import Flash from "@/components/Flash";
import TimeCardsView, { type Card } from "@/components/TimeCardsView";
import WeekBoard from "@/components/WeekBoard";
import SimulateForm from "@/components/SimulateForm";
import ConfirmButton from "@/components/ConfirmButton";
import { isAdmin, requireManager } from "@/lib/auth";
import { loadAutoPto } from "@/lib/autoPto";
import { clearSimulated, deleteSick, markSick } from "../actions";
import { prisma } from "@/lib/db";
import { entryMinutes } from "@/lib/payroll";
import { SIM_NOTE } from "@/lib/simulate";
import { addDays, mondayOf, fmtClock, fmtDateLong, fmtHms, isValidDate, nyParts, pad, payPeriodFor, rangeBoundsUtc, shiftPayPeriod, todayNY } from "@/lib/time";
import Link from "next/link";

export const dynamic = "force-dynamic";
const local = (d: Date | null) => {
  if (!d) return "";
  const p = nyParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.min)}`;
};
const KIND: Record<string, string> = { SICK: "Sick", PTO: "PTO", NO_SHOW: "No show", REQUESTED_OFF: "Requested off" };
const SLOT: Record<string, string> = { OPEN: "Open", SHIFT2: "Mid", CLOSE: "Close", "": "Whole day" };

export default async function Timecards({ searchParams }: { searchParams: { start?: string; end?: string; error?: string; ok?: string } }) {
  const me = await requireManager();
  const now = new Date();
  const today = todayNY();
  const users = await prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const valid = searchParams.start && searchParams.end && isValidDate(searchParams.start) && isValidDate(searchParams.end) && searchParams.start <= searchParams.end;
  const range = valid ? { start: searchParams.start!, end: searchParams.end! } : { start: mondayOf(today), end: addDays(mondayOf(today), 6) }; // default: this whole week (Mon-Sun), so sick/PTO on upcoming shifts shows
  const [from, to] = rangeBoundsUtc(range.start, range.end);
  const [entries, sick, simCount, uploads, autoPto] = await Promise.all([
    prisma.timeEntry.findMany({ where: { clockIn: { gte: from, lt: to } }, orderBy: { clockIn: "asc" } }),
    prisma.sickLog.findMany({ where: { date: { gte: range.start, lte: range.end } }, include: { user: true }, orderBy: { date: "asc" } }),
    prisma.timeEntry.count({ where: { note: SIM_NOTE } }),
    prisma.scheduleUpload.findMany({ select: { weekStart: true }, distinct: ["weekStart"], orderBy: { weekStart: "desc" } }),
    loadAutoPto(range, now),
  ]);
  const posted = new Set(uploads.map((u: { weekStart: string }) => u.weekStart));
  const thisMon = mondayOf(today);
  const simWeeks = Array.from({ length: 14 }, (_, i) => addDays(thisMon, (2 - i) * 7)).map((start) => ({ start, posted: posted.has(start) }));
  const returnTo = `/manager/timecards?start=${range.start}&end=${range.end}`;
  const wk = mondayOf(range.start);
  const prev = { start: addDays(wk, -7), end: addDays(wk, -1) };
  const next = { start: addDays(wk, 7), end: addDays(wk, 13) };
  const thisWeek = { start: mondayOf(today), end: addDays(mondayOf(today), 6) };
  const period = payPeriodFor(today);
  const prevPeriod = shiftPayPeriod(period, -1);

  const cards: Card[] = users.map((u) => {
    const mine = entries.filter((e) => e.userId === u.id);
    const secs = mine.reduce((a, e) => a + entryMinutes(e, now) * 60, 0);
    return {
      id: u.id,
      name: u.name,
      hasMarks: sick.some((x: { userId: string; kind: string }) => x.userId === u.id && (x.kind === "SICK" || x.kind === "PTO")) || autoPto.some((x) => x.userId === u.id),
      totalLabel: fmtHms(secs),
      ptoLabel: fmtHms((sick.filter((x: { userId: string; kind: string }) => x.userId === u.id && x.kind === "PTO").reduce((a: number, x: { hours: number }) => a + x.hours, 0) + autoPto.filter((x) => x.userId === u.id).reduce((a, x) => a + x.hours, 0)) * 3600),
      sickLabel: fmtHms(sick.filter((x: { userId: string; kind: string }) => x.userId === u.id && x.kind === "SICK").reduce((a: number, x: { hours: number }) => a + x.hours, 0) * 3600),
      entries: mine.map((e) => ({
        id: e.id,
        inLabel: fmtClock(e.clockIn),
        outLabel: e.clockOut ? fmtClock(e.clockOut) : null,
        totalLabel: e.clockOut ? fmtHms((e.clockOut.getTime() - e.clockIn.getTime()) / 1000) : null,
        inLocal: local(e.clockIn),
        outLocal: local(e.clockOut),
        note: e.note,
        edited: !!e.editedAt,
      })),
    };
  });

  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2>Time clock</h2>
        <p className="muted">Track when staff clock in and out, review their hours, and adjust time entries.</p>
        <form className="row">
          <div><label htmlFor="s">From</label><input id="s" type="date" name="start" defaultValue={range.start} /></div>
          <div><label htmlFor="e">To</label><input id="e" type="date" name="end" defaultValue={range.end} /></div>
          <button>Show</button>
          <Link className="btn ghost" href={`/manager/timecards?start=${prev.start}&end=${prev.end}`}>‹ Prev week</Link>
          <Link className="btn ghost" href={`/manager/timecards?start=${next.start}&end=${next.end}`}>Next week ›</Link>
          <Link className="btn ghost" href={`/manager/timecards?start=${thisWeek.start}&end=${thisWeek.end}`}>This week</Link>
          <Link className="btn ghost" href={`/manager/timecards?start=${prevPeriod.start}&end=${prevPeriod.end}`}>Prior pay period</Link>
          <Link className="btn ghost" href={`/manager/timecards?start=${period.start}&end=${period.end}`}>Pay period</Link>
        </form>
        <TimeCardsView cards={cards} everyone={users.map((u) => ({ id: u.id, name: u.name }))} returnTo={returnTo} admin={isAdmin(me)} />
      </section>

      <section className="card">
        <h2>Called out sick</h2>
        <h3>Way 1: by employee and date</h3>
        <form action={markSick} className="row">
          <div><label>Employee</label><select name="userId">{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
          <div><label>Date</label><input type="date" name="date" defaultValue={today} required /></div>
          <div><label>Sick hours</label><input type="number" name="hours" min="0.25" max="24" step="0.25" defaultValue={8} required style={{ width: 90 }} /></div>
          <div><label>Note</label><input name="note" /></div>
          <button>Mark sick</button>
        </form>

        <h3 style={{ marginTop: "1.5rem" }}>Way 2: pick a shift on the schedule</h3>
        <p className="muted">Click any shift, then choose Apply Sick Time, Apply PTO, No Show or Requested Off. Sick and PTO use that shift&apos;s hours.</p>
        <WeekBoard today={today} mode="pick" collapsible refreshKey={now.getTime()} />

        <h3 style={{ marginTop: "1.5rem" }}>Applied in this date range</h3>
        <table>
          <thead><tr><th>Date</th><th>Employee</th><th>Type</th><th>Shift</th><th className="num">Hours</th><th>Note</th><th></th></tr></thead>
          <tbody>
            {sick.length === 0 && <tr><td colSpan={7} className="muted">None in this range.</td></tr>}
            {sick.map((s) => (
              <tr key={s.id}><td>{fmtDateLong(s.date)}</td><td>{s.user.name}</td><td>{KIND[s.kind] ?? s.kind}</td><td>{SLOT[s.slot] ?? s.slot}</td><td className="num">{s.hours}</td><td>{s.note}</td>
                <td><form action={deleteSick}><input type="hidden" name="id" value={s.id} /><button className="ghost">Remove</button></form></td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Testing tools</h2>
        <p className="muted">Fills in clock-ins and clock-outs at each person&apos;s exact scheduled times for a posted week, so you can test payroll and reports without logging in as everyone. Pick a week and, if you like, a single day. Shifts marked sick, PTO, no show or requested off are skipped. Running it again replaces the earlier simulation for that week.</p>
        <SimulateForm weeks={simWeeks} />
        <form action={clearSimulated} style={{ marginTop: ".75rem" }}>
          <ConfirmButton message={`Remove all ${simCount} simulated time entries?`} className="ghost">Remove all simulated entries ({simCount})</ConfirmButton>
        </form>
        <p className="muted">Simulated entries are labeled &ldquo;{SIM_NOTE}&rdquo; in the note. Real punches are never touched.</p>
      </section>
    </>
  );
}
