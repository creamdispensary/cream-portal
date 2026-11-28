"use client";
import { useState } from "react";
import Calendar from "./Calendar";
import WeekBoard from "./WeekBoard";

/** Dashboard calendar: the week board by default, with the month grid one click away. */
export default function CalendarView({ today }: { today: string }) {
  const [mode, setMode] = useState<"week" | "month">("week");
  return (
    <div>
      <div className="tabs" role="tablist" aria-label="Calendar view">
        <a href="#week" role="tab" aria-selected={mode === "week"} className={mode === "week" ? "on" : ""} onClick={(e) => { e.preventDefault(); setMode("week"); }}>Week</a>
        <a href="#month" role="tab" aria-selected={mode === "month"} className={mode === "month" ? "on" : ""} onClick={(e) => { e.preventDefault(); setMode("month"); }}>Month</a>
      </div>
      {mode === "week" ? <WeekBoard today={today} /> : <Calendar today={today} />}
    </div>
  );
}
