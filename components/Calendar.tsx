"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import EmployeePicker from "./EmployeePicker";

type EvData = { id: string; title: string; date: string; endDate: string; allDay: boolean; start: string; end: string; notes: string; visibleTo?: string[] };
type Item = { id: string; date: string; kind: "external" | "event" | "pending" | "approved" | "pto" | "sick" | "shift" | "dayoff"; title: string; time?: string; detail?: string; ev?: EvData };
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const chipText = (it: Item) => ((it.kind === "event" || it.kind === "external") && it.time ? `${it.time} ${it.title}` : it.title);
const blank = (date: string): EvData => ({ id: "", title: "", date, endDate: date, allDay: true, start: "", end: "", notes: "", visibleTo: [] });

export default function Calendar({ today }: { today: string }) {
  const [y, m] = today.split("-").map(Number);
  const [cur, setCur] = useState({ y, m: m - 1 });
  const [items, setItems] = useState<Item[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [role, setRole] = useState("public");
  const [canEdit, setCanEdit] = useState(false);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [sel, setSel] = useState<string | null>(today);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState<EvData>(blank(today));
  const [formErr, setFormErr] = useState("");
  const [busy, setBusy] = useState(false);
  const dayDlg = useRef<HTMLDialogElement>(null);
  const evDlg = useRef<HTMLDialogElement>(null);

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(cur.y, cur.m, 1));
    const start = new Date(first);
    start.setUTCDate(1 - first.getUTCDay());
    const weeks = Math.ceil((first.getUTCDay() + new Date(Date.UTC(cur.y, cur.m + 1, 0)).getUTCDate()) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => {
      const d = new Date(start);
      d.setUTCDate(start.getUTCDate() + i);
      return { date: ymd(d), day: d.getUTCDate(), inMonth: d.getUTCMonth() === cur.m };
    });
  }, [cur]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`/api/calendar?start=${cells[0].date}&end=${cells[cells.length - 1].date}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        setItems(j.items ?? []);
        setErrors(j.errors ?? []);
        setRole(j.role ?? "public");
        setCanEdit(Boolean(j.canEdit));
        setStaff(j.staff ?? []);
        setLoading(false);
      })
      .catch(() => alive && (setErrors(["Couldn't load the calendar."]), setLoading(false)));
    return () => { alive = false; };
  }, [cells, reload]);

  const byDate = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of items) map.set(it.date, [...(map.get(it.date) ?? []), it]);
    return map;
  }, [items]);

  const move = (n: number) => setCur(({ y, m }) => { const d = new Date(Date.UTC(y, m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const title = new Date(Date.UTC(cur.y, cur.m, 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  const selItems = sel ? byDate.get(sel) ?? [] : [];
  const openDay = (d: string) => { setSel(d); dayDlg.current?.showModal(); };
  const openEvent = (e: EvData) => { setForm(e); setFormErr(""); dayDlg.current?.close(); evDlg.current?.showModal(); };

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true); setFormErr("");
    const r = await fetch(form.id ? `/api/events/${form.id}` : "/api/events", {
      method: form.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: form.title, date: form.date, endDate: form.endDate, allDay: form.allDay, start: form.start, end: form.end, notes: form.notes, ...(role === "manager" ? { visibleTo: form.visibleTo ?? [] } : {}) }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setFormErr(j.error ?? "Couldn't save the event.");
    evDlg.current?.close();
    setReload((n) => n + 1);
  };
  const remove = async () => {
    if (!form.id || !window.confirm("Delete this event?")) return;
    setBusy(true);
    const r = await fetch(`/api/events/${form.id}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) return setFormErr("Couldn't delete the event.");
    evDlg.current?.close();
    setReload((n) => n + 1);
  };

  return (
    <div>
      <div className="row" style={{ alignItems: "center", marginBottom: ".5rem" }}>
        <button className="ghost" onClick={() => move(-1)} aria-label="Previous month">‹</button>
        <strong style={{ minWidth: 150, textAlign: "center" }}>{title}</strong>
        <button className="ghost" onClick={() => move(1)} aria-label="Next month">›</button>
        <button className="ghost" onClick={() => setCur({ y, m: m - 1 })}>Today</button>
        {canEdit && <button className="gold" onClick={() => openEvent(blank(sel ?? today))}>+ Add event</button>}
        {loading && <span className="muted">Loading…</span>}
      </div>
      {errors.map((e) => <div key={e} className="msg warn">{e}</div>)}
      <div className="legend">
        <span><i style={{ background: "#c92a27", border: "1px solid #8f1b19" }} />★ Events</span>
        <span><i style={{ background: "#f7c9c6", border: "1px solid #e07a77" }} />Outlook events</span>
        <span><i style={{ background: "#1a1a1a" }} />Requested time off (approved)</span>
        {role !== "public" && <span><i style={{ background: "#002060" }} />PTO</span>}
        {role !== "public" && <span><i style={{ background: "#f07f1a" }} />Time off (pending)</span>}
        {role === "manager" && <span><i style={{ background: "#1f8a3b" }} />Sick (paid)</span>}
        {role !== "public" && <span><i style={{ background: "#2f6fb3" }} />Working</span>}
        {role !== "public" && <span><i style={{ background: "#d9d9d9", border: "1px dashed #9a9a9a" }} />Regular day off</span>}
      </div>
      <div className="cal" role="grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="dow">{d}</div>)}
        {cells.map((c) => (
          <div key={c.date} role="gridcell" tabIndex={0} className={`day${c.inMonth ? "" : " out"}${c.date === today ? " today" : ""}`}
            onClick={() => openDay(c.date)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDay(c.date); } }}>
            <div className="dn">{c.day}</div>
            {(byDate.get(c.date) ?? []).map((it) => it.ev
              ? <span key={it.id} role="button" tabIndex={0} title="Click to edit or delete this event" className={`chip ${it.kind} chip-click`}
                  onClick={(e) => { e.stopPropagation(); openEvent(it.ev!); }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); openEvent(it.ev!); } }}>{chipText(it)}</span>
              : <span key={it.id} className={`chip ${it.kind}`}>{chipText(it)}</span>)}
          </div>
        ))}
      </div>

      <dialog ref={dayDlg} style={{ minWidth: 300, maxWidth: 560, width: "90vw" }} onClick={(e) => { if (e.target === dayDlg.current) dayDlg.current?.close(); }}>
        {sel && (
          <>
            <h3 style={{ marginTop: 0 }}>{new Date(sel + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" })}</h3>
            {selItems.length === 0 ? <p className="muted">Nothing scheduled.</p> : (
              <ul style={{ paddingLeft: 0, listStyle: "none" }}>
                {selItems.map((it) => (
                  <li key={it.id} style={{ marginBottom: ".45rem" }}>
                    <span className={`chip ${it.kind}`} style={{ fontSize: ".85rem", padding: "3px 8px" }}>{chipText(it)}</span>
                    {it.detail && <div className="muted" style={{ marginLeft: 4 }}>{it.detail}</div>}
                    {it.ev && <button type="button" className="ghost" style={{ marginLeft: 4, padding: ".15rem .6rem", fontSize: ".85rem" }} onClick={() => openEvent(it.ev!)}>Edit or delete</button>}
                  </li>
                ))}
              </ul>
            )}
            <div className="row">
              {canEdit && <button type="button" className="gold" onClick={() => openEvent(blank(sel))}>+ Add event on this day</button>}
              <button type="button" onClick={() => dayDlg.current?.close()}>Close</button>
            </div>
          </>
        )}
      </dialog>

      <dialog ref={evDlg} style={{ width: "92vw", maxWidth: 480 }}>
        <form onSubmit={save}>
          <h3 style={{ marginTop: 0 }}>{form.id ? "Edit event" : "Add event"}</h3>
          {formErr && <div className="msg error">{formErr}</div>}
          <label htmlFor="evt">Title</label>
          <input id="evt" required maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ width: "100%" }} />
          <div className="row">
            <div><label htmlFor="evd">Date</label><input id="evd" type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value, endDate: form.endDate < e.target.value ? e.target.value : form.endDate })} /></div>
            <div><label htmlFor="eve">Ends (multi-day)</label><input id="eve" type="date" min={form.date} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></div>
          </div>
          <p><label className="inline"><input type="checkbox" checked={form.allDay} onChange={(e) => setForm({ ...form, allDay: e.target.checked })} /> All day</label></p>
          {!form.allDay && (
            <div className="row">
              <div><label htmlFor="evs">Start</label><input id="evs" type="time" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></div>
              <div><label htmlFor="evn">End</label><input id="evn" type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></div>
            </div>
          )}
          <label htmlFor="evo">Notes (optional)</label>
          <textarea id="evo" maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          {role === "manager" && (<>
            <label>Show this event to</label>
            <EmployeePicker staff={staff} value={form.visibleTo ?? []} onChange={(visibleTo) => setForm({ ...form, visibleTo })} />
          </>)}
          <div className="row" style={{ marginTop: ".8rem" }}>
            <button disabled={busy}>{busy ? "Saving…" : "Save event"}</button>
            <button type="button" className="ghost" onClick={() => evDlg.current?.close()}>Cancel</button>
            {form.id && <button type="button" className="danger" onClick={remove} disabled={busy}>Delete</button>}
          </div>
        </form>
      </dialog>
    </div>
  );
}
