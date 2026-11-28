"use client";
import { useState } from "react";
import { simulateWeek } from "@/app/manager/actions";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const add = (d: string, n: number) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

/** Pick a week from a dropdown (posted weeks are marked), optionally narrow to one day. */
export default function SimulateForm({ weeks }: { weeks: { start: string; posted: boolean }[] }) {
  const firstPosted = weeks.find((w) => w.posted)?.start ?? weeks[0]?.start ?? "";
  const [week, setWeek] = useState(firstPosted);
  return (
    <form action={simulateWeek} className="row">
      <div><label>Week</label>
        <select name="weekStart" value={week} onChange={(e) => setWeek(e.target.value)} required>
          {weeks.map((w) => <option key={w.start} value={w.start}>{nice(w.start)} to {nice(add(w.start, 6))}{w.posted ? "" : " (no schedule posted)"}</option>)}
        </select></div>
      <div><label>Days</label>
        <select name="day" key={week} defaultValue="">
          <option value="">Entire week</option>
          {DAYS.map((n, i) => <option key={n} value={add(week, i)}>{n} {nice(add(week, i))}</option>)}
        </select></div>
      <button>Simulate</button>
    </form>
  );
}
