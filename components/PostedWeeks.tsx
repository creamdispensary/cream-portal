"use client";
import { useState } from "react";
import WeekBoard from "./WeekBoard";

/** Each posted week is a button; clicking it shows that week's calendar right below. */
export default function PostedWeeks({ weeks, today, mode = "view" }: { weeks: { start: string; label: string }[]; today: string; mode?: "view" | "edit" }) {
  const [open, setOpen] = useState("");
  if (weeks.length === 0) return <p className="muted">No schedules posted yet.</p>;
  return (
    <div>
      <div className="row" style={{ flexWrap: "wrap", gap: ".5rem" }}>
        {weeks.map((w) => (
          <button key={w.start} type="button" className={open === w.start ? "" : "ghost"} aria-pressed={open === w.start} onClick={() => setOpen(open === w.start ? "" : w.start)}>
            {w.label}
          </button>
        ))}
      </div>
      {open && <div style={{ marginTop: "1rem" }}><WeekBoard today={today} mode={mode} weekStart={open} hideNav collapsible /></div>}
    </div>
  );
}
