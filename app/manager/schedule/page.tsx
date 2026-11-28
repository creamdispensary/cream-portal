import Flash from "@/components/Flash";
import ScheduleUpload from "@/components/ScheduleUpload";
import PostedWeeks from "@/components/PostedWeeks";
import WeeklyEditor from "@/components/WeeklyEditor";
import Link from "next/link";
import { deleteShift, saveShift } from "../actions";
import { isAdmin, requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { addDays, fmtDateLong, isValidDate, mondayOf, todayNY } from "@/lib/time";

export const dynamic = "force-dynamic";
const hhmm = (m: number | null) => (m === null ? "" : `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

export default async function SchedulePage({ searchParams }: { searchParams: { date?: string; mode?: string; error?: string; ok?: string } }) {
  const me = await requireManager();
  const date = searchParams.date && isValidDate(searchParams.date) ? searchParams.date : todayNY();
  const [days, shifts, users] = await Promise.all([
    prisma.scheduleShift.groupBy({ by: ["date"], _count: { _all: true }, orderBy: { date: "desc" }, take: 60 }),
    prisma.scheduleShift.findMany({ where: { date }, orderBy: [{ startMin: "asc" }] }),
    prisma.user.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const weeks = [...new Set(days.map((d: { date: string }) => mondayOf(d.date)))] as string[];
  const today = todayNY();
  const mode = !isAdmin(me) || searchParams.mode === "week" ? "week" : "day"; // non-admin managers only get the weekly calendar
  const label = (w: string) => `${fmtDateLong(w)} to ${fmtDateLong(addDays(w, 6))}`;
  const weekChoices = [...new Set([...weeks, mondayOf(today), mondayOf(addDays(today, 7))])].sort().reverse().map((w) => ({ start: w, label: label(w) }));
  const Fields = ({ s }: { s?: (typeof shifts)[number] }) => (
    <>
      {s && <input type="hidden" name="id" value={s.id} />}
      <input type="hidden" name="date" value={date} />
      <div className="grid2">
        <div><label>Employee</label><select name="userId" defaultValue={s?.userId ?? ""}><option value="">(not an account)</option>{users.map((u: { id: string; name: string }) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div><label>Slot</label><select name="slot" defaultValue={s?.slot ?? "OPEN"}><option value="OPEN">Open</option><option value="SHIFT2">Shift 2</option><option value="CLOSE">Close</option></select></div>
        <div><label>Start</label><input type="time" name="start" defaultValue={hhmm(s?.startMin ?? null)} /></div>
        <div><label>End</label><input type="time" name="end" defaultValue={hhmm(s?.endMin ?? null)} /></div>
        <div><label>Note (if no times)</label><input name="label" defaultValue={s && s.startMin === null ? s.label : ""} /></div>
      </div>
      <p><button>{s ? "Save" : "Add shift"}</button></p>
    </>
  );
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      {isAdmin(me) ? (
        <section className="card">
          <h2>Upload weekly schedule</h2>
          <p className="muted">Gray cells = regular day off, black cells = approved time off, dark blue cells = time off using PTO. You'll see a preview before anything is posted.</p>
          <ScheduleUpload />
        </section>
      ) : <div className="msg warn">Only the admin manager can upload a schedule. You can edit the schedule with the weekly calendar below.</div>}
      <section className="card">
        <h2>Edit the schedule</h2>
        <div className="tabs" role="tablist" aria-label="What to edit">
          {isAdmin(me) && <Link role="tab" aria-selected={mode === "day"} href={`/manager/schedule?mode=day&date=${date}`} className={mode === "day" ? "on" : ""}>Edit a Day</Link>}
          <Link role="tab" aria-selected={mode === "week"} href={`/manager/schedule?mode=week`} className={mode === "week" ? "on" : ""}>Edit Weekly Schedule</Link>
        </div>
        {mode === "week" && <WeeklyEditor weeks={weekChoices} today={today} />}
        {mode === "day" && <>
        <form className="row"><input type="hidden" name="mode" value="day" /><div><label htmlFor="d">Date</label><input id="d" type="date" name="date" defaultValue={date} /></div><button>Show</button></form>
        <h3>{fmtDateLong(date)}</h3>
        {shifts.length === 0 && <p className="muted">Nothing posted for this day.</p>}
        {shifts.map((s: (typeof shifts)[number]) => s.label === "TIME_OFF" || s.label === "PTO" || s.label === "UNAVAILABLE" ? (
          <p key={s.id}>{s.nameOnSheet}: {s.label === "TIME_OFF" ? "approved time off" : s.label === "PTO" ? "approved time off (PTO)" : "unavailable"} (from PDF) <form action={deleteShift} style={{ display: "inline" }}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="date" value={date} /><button className="ghost">Remove</button></form></p>
        ) : (
          <details className="edit" key={s.id}>
            <summary>{s.nameOnSheet} · {s.slot === "SHIFT2" ? "Shift 2" : s.slot} · {s.startMin !== null ? `${hhmm(s.startMin)}-${hhmm(s.endMin)}` : s.label}</summary>
            <form action={saveShift}><Fields s={s} /></form>
            <form action={deleteShift}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="date" value={date} /><button className="danger">Delete shift</button></form>
          </details>
        ))}
        <details className="edit"><summary>Add a shift to this day</summary><form action={saveShift}><Fields /></form></details>
        </>}
      </section>
      <section className="card">
        <h2>Posted weeks</h2>
        <p className="muted">Click a week to see its schedule.</p>
        <PostedWeeks today={today} weeks={[...weeks].sort().reverse().map((w) => ({ start: w, label: `${fmtDateLong(w)} to ${fmtDateLong(addDays(w, 6))}` }))} />
      </section>
    </>
  );
}
