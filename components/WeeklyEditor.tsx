"use client";
import { useState } from "react";
import WeekBoard from "./WeekBoard";

/** Pick a week from the list, then edit its calendar live right below. */
export default function WeeklyEditor({ weeks, today }: { weeks: { start: string; label: string }[]; today: string }) {
  const [week, setWeek] = useState("");
  return (
    <div>
      <div className="row">
        <div>
          <label htmlFor="wk">Week</label>
          <select id="wk" value={week} onChange={(e) => setWeek(e.target.value)}>
            <option value="">Choose a week…</option>
            {weeks.map((w) => <option key={w.start} value={w.start}>{w.label}</option>)}
          </select>
        </div>
      </div>
      {week && (
        <div style={{ marginTop: "1rem" }}>
          <WeekBoard today={today} mode="edit" weekStart={week} hideNav collapsible />
        </div>
      )}
    </div>
  );
}
