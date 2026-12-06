"use client";
import { useRef, useState } from "react";

type Week = {
  schedule: { weekStart: string; weekEnd: string; employees: { name: string; jobTitle: string }[]; shifts: { date: string; name: string; slot: string; startMin: number | null; endMin: number | null; label: string }[]; markers: { date: string; name: string; kind: string }[]; warnings: string[] };
  conflicts: { date: string; count: number }[];
  matches: { name: string; jobTitle: string; userName: string | null }[];
};

const lab = (m: number) => { const h = Math.floor(m / 60) % 24, mi = m % 60; return `${h % 12 || 12}${mi ? ":" + String(mi).padStart(2, "0") : ""}${h >= 12 ? "pm" : "am"}`; };

export default function ScheduleUpload() {
  const file = useRef<HTMLInputElement>(null);
  const [weeks, setWeeks] = useState<Week[] | null>(null);
  const [override, setOverride] = useState<Set<string>>(new Set());
  const [err, setErr] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);

  const parse = async () => {
    const f = file.current?.files?.[0];
    if (!f) return;
    setBusy(true); setErr(""); setResult(""); setWeeks(null); setOverride(new Set());
    const fd = new FormData(); fd.set("file", f);
    const r = await fetch("/api/schedule/parse", { method: "POST", body: fd });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "Upload failed.");
    setWeeks(j.weeks);
  };

  const post = async () => {
    const f = file.current?.files?.[0];
    if (!f) return;
    setBusy(true); setErr("");
    const fd = new FormData(); fd.set("file", f); fd.set("overrideDates", JSON.stringify([...override]));
    const r = await fetch("/api/schedule/commit", { method: "POST", body: fd });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "Posting failed.");
    setWeeks(null);
    setResult(`Posted ${j.postedDays} day(s).${j.replaced.length ? ` Replaced: ${j.replaced.join(", ")}.` : ""}${j.skipped.length ? ` Kept existing schedule for: ${j.skipped.join(", ")}.` : ""}${j.drive ? ` ${j.drive}` : ""}`);
    if (file.current) file.current.value = "";
  };

  const allConflicts = weeks?.flatMap((w) => w.conflicts.map((c) => c.date)) ?? [];
  const toggle = (d: string) => setOverride((s) => { const n = new Set(s); n.has(d) ? n.delete(d) : n.add(d); return n; });

  return (
    <div>
      {err && <div className="msg error">{err}</div>}
      {result && <div className="msg ok">{result}</div>}
      <div className="row">
        <div><label htmlFor="pdf">Weekly schedule (PDF)</label><input id="pdf" ref={file} type="file" accept="application/pdf" onChange={() => { setWeeks(null); setResult(""); }} /></div>
        <button onClick={parse} disabled={busy}>{busy ? "Reading…" : "Read schedule"}</button>
      </div>
      {weeks?.map((w) => (
        <div key={w.schedule.weekStart || "x"} style={{ marginTop: "1rem" }}>
          <h3>Week of {w.schedule.weekStart} to {w.schedule.weekEnd}</h3>
          {w.schedule.warnings.map((x) => <div className="msg warn" key={x}>{x}</div>)}
          <p className="muted">
            {w.schedule.shifts.filter((s) => s.startMin !== null).length} timed shifts · {w.schedule.markers.filter((m) => m.kind === "TIME_OFF").length} approved time-off blocks (black cells) · {w.schedule.markers.filter((m) => m.kind === "PTO").length} PTO blocks (dark blue cells) · {w.schedule.markers.filter((m) => m.kind === "UNAVAILABLE").length} unavailable blocks (gray cells)
          </p>
          <table>
            <thead><tr><th>Name on schedule</th><th>Role</th><th>Matched account</th></tr></thead>
            <tbody>{w.matches.map((m) => <tr key={m.name}><td>{m.name}</td><td>{m.jobTitle}</td><td>{m.userName ?? <span className="badge PENDING">No account: posts by name only</span>}</td></tr>)}</tbody>
          </table>
          <details style={{ marginTop: ".6rem" }}>
            <summary>Preview shifts</summary>
            <table>
              <thead><tr><th>Date</th><th>Slot</th><th>Who</th><th>Hours</th></tr></thead>
              <tbody>{w.schedule.shifts.map((s, i) => <tr key={i}><td>{s.date}</td><td>{s.slot === "SHIFT2" ? "Shift 2" : s.slot}</td><td>{s.name}</td><td>{s.startMin !== null && s.endMin !== null ? `${lab(s.startMin)}-${lab(s.endMin)}` : s.label}</td></tr>)}</tbody>
            </table>
          </details>
          {w.conflicts.length > 0 && (
            <div className="msg warn" style={{ marginTop: ".8rem" }}>
              <strong>{w.conflicts.length} of these days already have a posted schedule.</strong> Do you want to override them with this upload? Check the days to replace; unchecked days keep what's already posted.
              <div style={{ marginTop: ".4rem" }}>
                {w.conflicts.map((c) => <label key={c.date} className="inline" style={{ marginRight: "1rem" }}><input type="checkbox" checked={override.has(c.date)} onChange={() => toggle(c.date)} /> {c.date} ({c.count} entries)</label>)}
                <button type="button" className="ghost" onClick={() => setOverride(new Set(allConflicts))}>Override all</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {weeks && weeks.some((w) => w.schedule.weekStart) && <p><button onClick={post} disabled={busy}>{busy ? "Posting…" : "Post schedule to calendar"}</button></p>}
    </div>
  );
}
