"use client";
import { useEffect, useRef, useState } from "react";
import EmployeePicker from "./EmployeePicker";

export type EvData = { id: string; title: string; date: string; endDate: string; allDay: boolean; start: string; end: string; notes: string; visibleTo?: string[] };
export const blankEvent = (date: string): EvData => ({ id: "", title: "", date, endDate: date, allDay: true, start: "", end: "", notes: "", visibleTo: [] });

/** Add / edit / delete an event. Open it by passing a value; it closes itself on save, delete or cancel. */
export default function EventDialog({ value, onClose, onSaved, staff }: { value: EvData | null; onClose: () => void; onSaved: () => void; staff?: { id: string; name: string }[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState<EvData>(blankEvent(""));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (value) {
      setForm(value);
      setErr("");
      if (!d.open) d.showModal();
    } else if (d.open) d.close();
  }, [value]);

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true); setErr("");
    const r = await fetch(form.id ? `/api/events/${form.id}` : "/api/events", {
      method: form.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: form.title, date: form.date, endDate: form.endDate, allDay: form.allDay, start: form.start, end: form.end, notes: form.notes, ...(staff ? { visibleTo: form.visibleTo ?? [] } : {}) }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "Couldn't save the event.");
    onSaved();
    onClose();
  };
  const remove = async () => {
    if (!form.id || !window.confirm("Delete this event?")) return;
    setBusy(true);
    const r = await fetch(`/api/events/${form.id}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) return setErr("Couldn't delete the event.");
    onSaved();
    onClose();
  };

  return (
    <dialog ref={ref} style={{ width: "92vw", maxWidth: 480 }} onClose={onClose}>
      <form onSubmit={save}>
        <h3 style={{ marginTop: 0 }}>{form.id ? "Edit or delete event" : "Add event"}</h3>
        {err && <div className="msg error">{err}</div>}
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
        {staff && (<>
          <label>Show this event to</label>
          <EmployeePicker staff={staff} value={form.visibleTo ?? []} onChange={(visibleTo) => setForm({ ...form, visibleTo })} />
        </>)}
        <div className="row" style={{ marginTop: ".8rem" }}>
          <button disabled={busy}>{busy ? "Saving…" : "Save event"}</button>
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          {form.id && <button type="button" className="danger" onClick={remove} disabled={busy}>Delete</button>}
        </div>
      </form>
    </dialog>
  );
}
