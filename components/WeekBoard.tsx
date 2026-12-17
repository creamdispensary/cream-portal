"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import EventDialog, { blankEvent, type EvData } from "./EventDialog";
import type { Cell, WeekDay, WeekPerson } from "@/lib/week";

type EventItem = { id: string; date: string; kind: "event" | "external"; title: string; time?: string; detail?: string; ev?: EvData };
type Data = { weekStart: string; weekEnd: string; people: WeekPerson[]; days: WeekDay[]; events: EventItem[]; errors: string[]; role: string; canEdit: boolean; staff?: { id: string; name: string }[]; draftCount?: number; viewerId?: string };

/**
 * view  = the dashboard calendar (read only, events can be added)
 * pick  = managers click a shift to apply sick time / PTO / no show / requested off
 * edit  = managers change the posted schedule cell by cell
 */
export type BoardMode = "view" | "pick" | "edit";

const SLOT_LABELS = ["Open", "Shift 2", "Close"];
const SLOT_KEYS = ["OPEN", "SHIFT2", "CLOSE"];
// day colors follow the PDF schedule: Mon green, Tue red, Wed orange, Thu blue, Fri purple, Sat magenta, Sun green
const DAY_COLORS = ["#6aa84f", "#d93025", "#e69500", "#1a8fe3", "#7a3fa0", "#c026b8", "#1fbf4a"];
const pad = (n: number) => String(n).padStart(2, "0");
const addDays = (s: string, n: number) => {
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
const mondayOf = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return addDays(s, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));
};
const fmt = (s: string, o: Intl.DateTimeFormatOptions) => new Date(s + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", ...o });
const hhmm = (m: number | null | undefined) => (m === null || m === undefined ? "" : `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`);
const weekLabel = (s: string) => `${fmt(s, { month: "short", day: "numeric" })} - ${fmt(addDays(s, 6), { month: "short", day: "numeric", year: "numeric" })}`;

function CellView({ c, first, onClick, active }: { c: Cell; first: boolean; onClick?: (e: React.MouseEvent<HTMLTableCellElement>) => void; active?: boolean }) {
  const cls = `wk-c${onClick ? " wk-click" : ""}${active ? " wk-active" : ""}`;
  switch (c.k) {
    case "work":
      return <td className={`${cls} wk-work`} onClick={onClick}>{c.text ? <span className="wk-note">{c.text}</span> : <>{c.a}<br />-{c.b}</>}</td>;
    case "off":
      return <td className={`${cls} wk-off`} title={c.tip} onClick={onClick}>{first ? "Off" : ""}</td>;
    case "pto":
      return <td className={`${cls} wk-pto`} title={c.tip} onClick={onClick}>{first ? "PTO" : ""}</td>;
    case "pending":
      return <td className={`${cls} wk-pending`} title={c.tip} onClick={onClick}>{first ? "Pending" : ""}</td>;
    case "sick":
      return <td className={`${cls} wk-sick`} title={c.tip} onClick={onClick}>{first ? "Sick" : ""}</td>;
    case "noshow":
      return <td className={`${cls} wk-noshow`} title={c.tip} onClick={onClick}>{first ? "No show" : ""}</td>;
    case "rest":
      return <td className={`${cls} wk-rest`} title="Day off" onClick={onClick} />;
    default:
      return <td className={cls} onClick={onClick} />;
  }
}

type Picked = { person: WeekPerson; day: WeekDay; slot: number; cell: Cell; x: number; y: number };

export default function WeekBoard({ today, mode = "view", weekStart, hideNav = false, collapsible = false, refreshKey }: { today: string; mode?: BoardMode; weekStart?: string; hideNav?: boolean; collapsible?: boolean; refreshKey?: number }) {
  const thisWeek = mondayOf(today);
  const [start, setStart] = useState(weekStart ?? thisWeek);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [reload, setReload] = useState(0);
  const [dlg, setDlg] = useState<EvData | null>(null);
  const [hidden, setHidden] = useState(false);
  const router = useRouter();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [popErr, setPopErr] = useState("");
  const [swapOpts, setSwapOpts] = useState<{ id: string; label: string }[] | null>(null); // my shifts I could offer (view mode)
  const [swapMine, setSwapMine] = useState("");
  const [swapNote, setSwapNote] = useState("");
  const [swapKind, setSwapKind] = useState<"swap" | "take">("swap");
  const [swapDone, setSwapDone] = useState(""); // confirmation shown after a swap request is sent
  const [ptoHours, setPtoHours] = useState<string | null>(null); // set while the "how many PTO hours?" box is open
  const [form, setForm] = useState({ start: "", end: "", label: "" });
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => { if (weekStart) setStart(weekStart); }, [weekStart]);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/week?start=${start}${mode === "edit" ? "&draft=1" : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { if (alive) { setData(j); setErr(""); setLoading(false); } })
      .catch(() => { if (alive) { setErr("Couldn't load the schedule."); setLoading(false); } });
    return () => { alive = false; };
  }, [start, reload, refreshKey]);
  // staged (unsaved) edits for the week in the editor
  const [staged, setStaged] = useState<{ id: string; summary: string }[]>([]);
  const [showStaged, setShowStaged] = useState(false);
  useEffect(() => {
    if (mode !== "edit") return;
    fetch(`/api/schedule/draft?start=${start}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : { ops: [] })).then((j) => setStaged(j.ops ?? [])).catch(() => {});
  }, [mode, start, reload]);
  const draftAction = async (action: "save" | "discard") => {
    if (action === "discard" && !window.confirm(`Throw away ${staged.length} unsaved change${staged.length === 1 ? "" : "s"}? The main calendar stays as it is.`)) return;
    setBusy(true);
    const r = await fetch("/api/schedule/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, start }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) setErr(j.error ?? "Couldn't save the changes."); else { setErr(""); setNote(j.message ?? "Done."); }
    setReload((n) => n + 1); router.refresh();
  };
  const undoOne = async (id: string) => {
    await fetch(`/api/schedule/draft?id=${id}`, { method: "DELETE" });
    setReload((n) => n + 1);
  };
  useEffect(() => {
    if (!picked) return;
    // the menu stays put while you scroll; it closes with the X or the Escape key
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPicked(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked]);

  const end = addDays(start, 6);
  const range = weekLabel(start);
  const people = data?.people ?? [];
  const role = data?.role ?? "public";
  const interactive = mode !== "view" && role === "manager";
  const showEvents = mode === "view";
  const viewerId = data?.viewerId;
  // anyone signed in can click another person's upcoming timed shift to ask for a swap
  // managers can mark today's and earlier shifts sick / PTO / no show right on the dashboard calendar
  const markable = (day: WeekDay, c: Cell) => mode === "view" && role === "manager" && day.date <= today && (Boolean(c.sid) || Boolean(c.mark));
  const swappable = (p: WeekPerson, day: WeekDay, c: Cell) => mode === "view" && role !== "public" && Boolean(viewerId) && c.k === "work" && !c.text && Boolean(c.sid) && Boolean(p.userId) && p.userId !== viewerId && day.date >= today;

  const openCell = (e: React.MouseEvent, person: WeekPerson, day: WeekDay, slot: number, cell: Cell) => {
    if (mode === "pick" && !cell.sid && !cell.mark) return; // only scheduled shifts (or already-marked cells) can be clicked
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPopErr("");
    setPtoHours(null);
    setSwapOpts(null); setSwapMine(""); setSwapNote(""); setSwapDone(""); setSwapKind("swap");
    if (mode === "view" && day.date >= today && cell.k === "work" && person.userId !== viewerId) fetch(`/api/swap?week=${day.date}`, { cache: "no-store" }).then((r) => r.json()).then((j) => { setSwapOpts(j.shifts ?? []); setSwapMine(j.shifts?.[0]?.id ?? ""); }).catch(() => setSwapOpts([]));
    setForm({ start: hhmm(cell.sm), end: hhmm(cell.em), label: cell.k === "work" && cell.text ? cell.text : "" });
    setPicked({ person, day, slot, cell, x: Math.max(8, Math.min(r.left, window.innerWidth - 300)), y: Math.min(r.bottom + 4, window.innerHeight - 330) });
  };

  const send = async (url: string, body: unknown, method = "POST") => {
    setBusy(true); setPopErr("");
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setPopErr(j.error ?? "Couldn't save that."); return false; }
    setPicked(null);
    setNote(j.message ?? "Saved.");
    setReload((n) => n + 1);
    router.refresh(); // update totals elsewhere on the page
    return true;
  };
  const sendSwap = async () => {
    if (!picked?.cell.sid || (swapKind === "swap" && !swapMine)) return;
    setBusy(true); setPopErr("");
    const r = await fetch("/api/swap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(swapKind === "take" ? { theirSid: picked.cell.sid, pickup: true, note: swapNote } : { theirSid: picked.cell.sid, mySid: swapMine, note: swapNote }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setPopErr(j.error ?? "Couldn't send that request."); return; }
    setSwapDone(j.message ?? "Swap request sent.");
    setNote(j.message ?? "Swap request sent.");
    router.refresh();
  };
  const mark = (kind: string) => picked?.cell.sid && send("/api/shift-mark", { sid: picked.cell.sid, kind });
  const removeMark = async () => {
    if (!picked?.cell.mark) return;
    setBusy(true);
    await fetch(`/api/shift-mark?id=${picked.cell.mark}&slot=${picked.slot >= 0 ? SLOT_KEYS[picked.slot] : ""}`, { method: "DELETE" });
    setBusy(false); setPicked(null); setNote("Mark removed."); setReload((n) => n + 1); router.refresh();
  };
  const edit = (op: string, extra: Record<string, unknown> = {}) =>
    picked && send("/api/schedule/cell", { date: picked.day.date, name: picked.person.name, userId: picked.person.userId, title: picked.day.titles?.[picked.person.key] ?? picked.person.title, slot: SLOT_KEYS[picked.slot], op, ...extra });

  const weeks = Array.from({ length: 28 }, (_, i) => addDays(thisWeek, 7 - i * 7)); // next week, this week, then back 26 weeks

  return (
    <div ref={wrap}>
      <div className="row" style={{ alignItems: "center", marginBottom: ".6rem" }}>
        {collapsible && <button type="button" className="ghost" onClick={() => setHidden(!hidden)}>{hidden ? "Show calendar" : "Hide"}</button>}
        {!hideNav && (
          <>
            <button className="ghost" onClick={() => setStart(addDays(start, -7))}>‹ Previous week</button>
            {mode === "pick" ? (
              <select aria-label="Choose a week" value={start} onChange={(e) => setStart(e.target.value)}>
                {!weeks.includes(start) && <option value={start}>{range}</option>}
                {weeks.map((w) => <option key={w} value={w}>{weekLabel(w)}{w === thisWeek ? " (this week)" : ""}</option>)}
              </select>
            ) : <strong style={{ minWidth: 190, textAlign: "center" }}>{range}</strong>}
            <button className="ghost" onClick={() => setStart(addDays(start, 7))}>Next week ›</button>
            {start !== thisWeek && <button className="ghost" onClick={() => setStart(thisWeek)}>This week</button>}
          </>
        )}
        {hideNav && <strong>{range}</strong>}
        {showEvents && data?.canEdit && <button className="gold" onClick={() => setDlg(blankEvent(start <= today && today <= end ? today : start))}>+ Add event</button>}
        {loading && <span className="muted">Loading…</span>}
      </div>
      {mode === "pick" && interactive && <p className="muted" style={{ margin: "0 0 .5rem" }}>Click a scheduled shift to apply sick time, PTO, a no show, or requested off.</p>}
      {mode === "edit" && interactive && <p className="muted" style={{ margin: "0 0 .5rem" }}>Click any cell to change it (times, note, requested off, day off, PTO, sick, no show). Your changes are held as a draft: the main calendar only changes after you click <strong>Save schedule changes</strong>.</p>}
      {mode === "edit" && interactive && staged.length > 0 && (
        <div className="msg warn wk-draftbar" role="status">
          <div className="row" style={{ alignItems: "center" }}>
            <strong>{staged.length} unsaved change{staged.length === 1 ? "" : "s"}</strong>
            <span className="muted">Not on the main calendar yet.</span>
            <button type="button" disabled={busy} onClick={() => draftAction("save")}>Save schedule changes</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => draftAction("discard")}>Discard changes</button>
            <button type="button" className="ghost" onClick={() => setShowStaged(!showStaged)}>{showStaged ? "Hide list" : "Review list"}</button>
          </div>
          {showStaged && (
            <ul style={{ margin: ".5rem 0 0", paddingLeft: "1.1rem" }}>
              {staged.map((o) => <li key={o.id}>{o.summary} <button type="button" className="ghost wk-edit" onClick={() => undoOne(o.id)}>Undo</button></li>)}
            </ul>
          )}
        </div>
      )}
      {note && <div className="msg ok" role="status">{note} <button type="button" className="ghost wk-edit" onClick={() => setNote("")}>Dismiss</button></div>}
      {err && <div className="msg warn">{err}</div>}
      {data?.errors.map((e) => <div key={e} className="msg warn">{e}</div>)}
      {hidden ? null : (
        <>
          <div className="legend">
            {role !== "public" && <span><i style={{ background: "#dbe9f7", border: "1px solid #9bbbe0" }} />Working</span>}
            {role !== "public" && <span><i style={{ background: "#1a1a1a" }} />Requested time off</span>}
            {role !== "public" && <span><i style={{ background: "#002060" }} />PTO</span>}
            {role !== "public" && <span><i style={{ background: "#f9a24b", border: "1px solid #e06f00" }} />Pending request</span>}
            {role === "manager" && <span><i style={{ background: "#1f8a3b" }} />Sick (paid)</span>}
            {role === "manager" && <span><i style={{ background: "#6d1510" }} />No show</span>}
            {role !== "public" && <span><i style={{ background: "#d9d9d9" }} />Regular day off</span>}
            {showEvents && <span><i style={{ background: "#c92a27", border: "1px solid #8f1b19" }} />★ Event</span>}
            {showEvents && <span><i style={{ background: "#f7c9c6", border: "1px solid #e07a77" }} />Outlook event</span>}
          </div>
          {role === "public" && <p className="muted">Sign in to see the staff schedule. Events are shown to everyone.</p>}
          {role !== "public" && data && people.length === 0 && !data.days.some((d) => d.posted) && <p className="muted">No schedule has been posted for this week yet.</p>}

          {(data?.days ?? Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), posted: false, cells: {} as Record<string, Cell[]>, titles: {} as Record<string, string> }))).map((day, i) => {
            const evs = showEvents ? (data?.events ?? []).filter((e) => e.date === day.date) : [];
            const color = DAY_COLORS[i];
            const showGrid = people.length > 0;
            return (
              <div key={day.date} className="wk-scroll">
                <table className={`wk${day.date === today ? " wk-today" : ""}`}>
                  <thead>
                    <tr>
                      <th className="wk-day" style={{ color }}>{fmt(day.date, { weekday: "short" })}<br />{fmt(day.date, { month: "short", day: "numeric" })}{day.date === today && <div className="wk-tag">Today</div>}</th>
                      {showGrid && people.map((p) => (
                        <th key={p.key} className="wk-name">
                          <span>{p.name}</span>{(day.titles?.[p.key] ?? p.title) && <small>{day.titles?.[p.key] ?? p.title}</small>}
                          {mode === "edit" && interactive && day.posted && <button type="button" className="wk-rest-btn" title={`Mark ${p.name} off for the whole day`} onClick={(e) => openCell(e, p, day, -1, { k: "empty" })}>day…</button>}
                        </th>
                      ))}
                      {!showGrid && <th className="wk-name" />}
                    </tr>
                  </thead>
                  <tbody>
                    {showGrid && SLOT_LABELS.map((label, s) => (
                      <tr key={label}>
                        <td className="wk-slot" style={{ borderLeftColor: color }}>{label}</td>
                        {people.map((p) => {
                          const cells = day.cells[p.key] ?? [{ k: "empty" }, { k: "empty" }, { k: "empty" }];
                          const c = cells[s] as Cell;
                          const first = s === 0 || cells[s - 1].k !== c.k;
                          const can = (interactive && (mode === "edit" || Boolean(c.sid) || Boolean(c.mark))) || swappable(p, day, c) || markable(day, c);
                          const on = picked?.person.key === p.key && picked.day.date === day.date && picked.slot === s;
                          return <CellView key={p.key} c={c} first={first} active={on} onClick={can ? (e) => openCell(e, p, day, s, c) : undefined} />;
                        })}
                      </tr>
                    ))}
                    {evs.length > 0 && (
                      <tr>
                        <td className="wk-slot wk-evlabel">Events</td>
                        <td className="wk-events" colSpan={Math.max(people.length, 1)}>
                          {evs.map((e) => (
                            <div key={e.id} className={`${e.kind === "event" ? "wk-ev" : "wk-ev wk-ext"}${e.ev ? " wk-ev-click" : ""}`}
                              {...(e.ev ? { role: "button", tabIndex: 0, title: "Click to edit or delete this event", onClick: () => setDlg(e.ev!), onKeyDown: (k: React.KeyboardEvent) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); setDlg(e.ev!); } } } : {})}>
                              <span>{e.kind === "event" ? "★ " : ""}{e.time ? `${e.time} ` : ""}{e.title}{e.detail && e.detail !== "All day" ? <em> · {e.detail}</em> : null}</span>
                              {e.ev && <span className="wk-edit-hint">Edit / Delete</span>}
                            </div>
                          ))}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            );
          })}
        </>
      )}

      {picked && (
        <div className="wk-pop" role="dialog" aria-label="Shift options">
          <div className="wk-pop-head">
            <div>
              <strong>{picked.person.name}</strong>
              <div className="muted">{fmt(picked.day.date, { weekday: "short", month: "short", day: "numeric" })}{picked.slot >= 0 ? ` · ${SLOT_LABELS[picked.slot]}` : " · whole day"}{picked.cell.hrs ? ` · ${picked.cell.hrs} hrs` : ""}</div>
            </div>
            <button type="button" className="ghost wk-x" aria-label="Close" onClick={() => setPicked(null)}>✕</button>
          </div>
          {popErr && <div className="msg error" style={{ margin: ".4rem 0" }}>{popErr}</div>}

          {mode === "view" && swapDone && (
            <div className="msg ok" role="status" style={{ margin: ".4rem 0" }}>
              <strong>✓ Request sent.</strong> {swapDone}
              <div style={{ marginTop: ".5rem" }}><button type="button" onClick={() => setPicked(null)}>Done</button></div>
            </div>
          )}
          {mode === "view" && !swapDone && swappable(picked.person, picked.day, picked.cell) && (
            <div className="wk-menu">
              <strong>{swapKind === "take" ? "Ask to take this shift" : "Request a shift swap"}</strong>
              <div role="radiogroup" aria-label="Swap or take" style={{ display: "flex", gap: ".5rem", flexWrap: "wrap" }}>
                <label style={{ display: "inline-flex", gap: ".4rem", alignItems: "center" }}><input type="radio" name="swapkind" checked={swapKind === "swap"} onChange={() => setSwapKind("swap")} />Swap (I give one of my shifts)</label>
                <label style={{ display: "inline-flex", gap: ".4rem", alignItems: "center" }}><input type="radio" name="swapkind" checked={swapKind === "take"} onChange={() => setSwapKind("take")} />Just take it (nothing in return)</label>
              </div>
              {swapKind === "take" ? (
                <>
                  <span className="muted">You would take this shift from {picked.person.name} and give nothing back. {picked.person.name} agrees first, then a manager approves.</span>
                  <label>Note (optional)<input value={swapNote} maxLength={300} onChange={(e) => setSwapNote(e.target.value)} /></label>
                  <button type="button" disabled={busy} onClick={sendSwap}>Ask to take this shift</button>
                </>
              ) : (
                <>
                  <span className="muted">{picked.person.name} would take one of your shifts from this same week, and you would take this one. {picked.person.name} accepts first, then a manager approves.</span>
                  {swapOpts === null ? <span className="muted">Loading your shifts…</span> : swapOpts.length === 0 ? <span className="muted">You have no shifts in that same week (Mon to Sun) that can be swapped. Swaps are only allowed within one week. You can still choose “Just take it”.</span> : (
                    <>
                      <label>{picked.person.name} takes my shift:
                        <select value={swapMine} onChange={(e) => setSwapMine(e.target.value)}>
                          {swapOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                        </select>
                      </label>
                      <label>Note (optional)<input value={swapNote} maxLength={300} onChange={(e) => setSwapNote(e.target.value)} /></label>
                      <button type="button" disabled={busy || !swapMine} onClick={sendSwap}>Send swap request</button>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {(mode === "pick" || markable(picked.day, picked.cell)) && (
            <div className="wk-menu">
              {picked.cell.sid ? <>
                <button type="button" disabled={busy} onClick={() => mark("SICK")}>Apply Sick Time</button>
                <button type="button" disabled={busy} onClick={() => mark("PTO")}>Apply PTO</button>
                <button type="button" disabled={busy} onClick={() => mark("NO_SHOW")}>No Show</button>
                <button type="button" disabled={busy} onClick={() => mark("REQUESTED_OFF")}>Requested Off</button>
              </> : <p className="muted">This day was marked by employee and date. You can remove it here.</p>}
              {picked.cell.mark && <button type="button" className="ghost" disabled={busy} onClick={removeMark}>Remove mark</button>}
            </div>
          )}

          {mode === "edit" && picked.slot >= 0 && (
            <>
              <div className="grid2" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <div><label>Start</label><input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></div>
                <div><label>End</label><input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></div>
              </div>
              <div className="wk-menu">
                <button type="button" disabled={busy} onClick={() => edit("shift", { start: form.start, end: form.end })}>Save shift</button>
              </div>
              <label>Or a note instead of times</label>
              <input value={form.label} placeholder="e.g. Break Coverage / As Needed" onChange={(e) => setForm({ ...form, label: e.target.value })} style={{ width: "100%" }} />
              <div className="wk-menu">
                <button type="button" className="ghost" disabled={busy} onClick={() => edit("note", { label: form.label })}>Save note</button>
                <button type="button" className="ghost" disabled={busy} onClick={() => edit("off")}>Requested off</button>
                <button type="button" className="ghost" disabled={busy} title="Gray, like a regular day off" onClick={() => edit("rest")}>Day off (gray)</button>
                <button type="button" className="ghost" disabled={busy} onClick={() => setPtoHours(String(picked.cell.hrs ?? 8))}>Mark PTO</button>
                <button type="button" className="wk-btn-sick" disabled={busy} title="Green. Paid for the hours this shift was scheduled" onClick={() => edit("sick")}>Sick (green)</button>
                <button type="button" className="ghost" disabled={busy} title="Marks the shift as a no show (0 hours)" onClick={() => edit("noshow")}>No show</button>
                {picked.cell.mark && <button type="button" className="ghost" disabled={busy} title="Takes the sick / no show mark off and keeps the shift" onClick={() => edit("unmark")}>Remove sick / no show mark</button>}
                <button type="button" className="danger" disabled={busy} onClick={() => edit("clear")}>Clear this cell</button>
              </div>
              {ptoHours !== null && (
                <div className="wk-ptoask">
                  <label>How many PTO hours?</label>
                  <div className="row" style={{ alignItems: "center", gap: ".4rem" }}>
                    <input type="number" min="0.25" max="24" step="0.25" value={ptoHours} autoFocus onChange={(e) => setPtoHours(e.target.value)} style={{ width: 90 }} />
                    <button type="button" disabled={busy} onClick={() => edit("pto", { hours: Number(ptoHours) })}>Apply PTO</button>
                    <button type="button" className="ghost" disabled={busy} onClick={() => setPtoHours(null)}>Cancel</button>
                  </div>
                  <span className="muted">These hours are paid and show on Hours &amp; Labor.</span>
                </div>
              )}
            </>
          )}
          {mode === "edit" && picked.slot < 0 && (
            <div className="wk-menu">
              <button type="button" disabled={busy} onClick={() => edit("rest")}>Day off (gray) for the whole day</button>
              <button type="button" className="wk-btn-sick" disabled={busy} title="Green. Paid for every hour scheduled that day" onClick={() => edit("sick", { slot: "ALL" })}>Sick all day (green)</button>
              <button type="button" className="ghost" disabled={busy} onClick={() => edit("noshow", { slot: "ALL" })}>No show all day</button>
              <button type="button" className="ghost" disabled={busy} title="Takes sick / no show marks off for the day and keeps the shifts" onClick={() => edit("unmark", { slot: "ALL" })}>Remove sick / no show marks</button>
            </div>
          )}
        </div>
      )}
      {showEvents && <EventDialog value={dlg} onClose={() => setDlg(null)} onSaved={() => setReload((n) => n + 1)} staff={role === "manager" ? data?.staff : undefined} />}
    </div>
  );
}
