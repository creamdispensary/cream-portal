"use client";
import { useRef, useState } from "react";
import { deleteTimeEntry, saveTimeEntry } from "@/app/manager/actions";

export type CardEntry = { id: string; inLabel: string; outLabel: string | null; totalLabel: string | null; inLocal: string; outLocal: string; note: string; edited: boolean };
export type Card = { id: string; name: string; totalLabel: string; ptoLabel: string; sickLabel: string; hasMarks?: boolean; entries: CardEntry[] };

/** What the "Adjust employee clock" window is working on: an existing punch, or a new one for someone. */
type Adjust = { id: string; userId: string; name: string; inLocal: string; outLocal: string; note: string; isNew: boolean };

export default function TimeCardsView({ cards, everyone, returnTo, admin }: { cards: Card[]; everyone: { id: string; name: string }[]; returnTo: string; admin: boolean }) {
  const [q, setQ] = useState("");
  const [adj, setAdj] = useState<Adjust | null>(null);
  const [openCount, setOpenCount] = useState(0); // changes each time the window opens, so its fields start fresh
  const dlg = useRef<HTMLDialogElement>(null);
  // show anyone who punched in OR has sick/PTO applied in this range (they may not have clocked in yet)
  const withEntries = cards.filter((c) => c.entries.length > 0 || c.hasMarks);
  const shown = withEntries.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));

  const open = (a: Adjust) => { setAdj(a); setOpenCount((n) => n + 1); dlg.current?.showModal(); };
  const close = () => dlg.current?.close();

  return (
    <>
      <div className="tc-bar">
        <input className="tc-search" type="search" placeholder="Search by name…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search by name" />
        <button type="button" className="ghost" onClick={() => open({ id: "", userId: "", name: "", inLocal: "", outLocal: "", note: "", isNew: true })}>+ Add time entry</button>
      </div>
      {withEntries.length === 0 && <p className="muted">No one clocked in or has sick/PTO applied in this date range.</p>}
      {withEntries.length > 0 && shown.length === 0 && <p className="muted">No employees match.</p>}
      {shown.map((c) => (
        <div className="tc-card" key={c.id}>
          <div className="tc-head"><strong>{c.name}</strong><span className="tc-totals"><span className="tc-total">Total: {c.totalLabel}</span><span>PTO: {c.ptoLabel}</span><span>Sick time: {c.sickLabel}</span></span></div>
          {c.entries.length === 0 && <p className="muted" style={{ margin: ".4rem 0" }}>No clock-ins in this date range.</p>}
          <table className="tc-table" hidden={c.entries.length === 0}>
            <thead><tr><th>Clocked in</th><th>Clocked out</th><th>Total</th><th className="tc-act">Actions</th></tr></thead>
            <tbody>
              {c.entries.map((e) => (
                <tr key={e.id}>
                  <td>{e.inLabel}</td>
                  <td>{e.outLabel ?? <em className="muted">still clocked in</em>}</td>
                  <td>{e.totalLabel ?? "—"}{e.edited ? <span className="muted"> · edited</span> : null}</td>
                  <td className="tc-act">
                    <button type="button" className="tc-pencil" aria-label={`Adjust ${c.name}'s clock`} title="Adjust" onClick={() => open({ id: e.id, userId: c.id, name: c.name, inLocal: e.inLocal, outLocal: e.outLocal, note: e.note, isNew: false })}>✎</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      <dialog ref={dlg} className="tc-dialog" onClose={() => setAdj(null)}>
        {adj && (
          <form action={saveTimeEntry} key={openCount}>
            <input type="hidden" name="id" value={adj.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <div className="tc-dhead">
              <button type="button" className="tc-x" onClick={close} aria-label="Close">✕</button>
              <h3>{adj.isNew ? "Add employee clock" : "Adjust employee clock"}</h3>
            </div>
            {!adj.isNew && <p className="muted tc-who">{adj.name}</p>}
            <div className="tc-fields">
              {adj.isNew && (<>
                <label>Employee<span className="req">*</span></label>
                <select name="userId" required defaultValue=""><option value="" disabled>Choose an employee</option>{everyone.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
              </>)}
              <label>Start date<span className="req">*</span></label>
              <input type="datetime-local" name="clockIn" defaultValue={adj.inLocal} required />
              <label>End date<span className="req">*</span></label>
              <div>
                <input type="datetime-local" name="clockOut" defaultValue={adj.outLocal} required={adj.isNew || adj.outLocal !== ""} />
                {!adj.isNew && adj.outLocal === "" && <div className="muted" style={{ fontSize: ".8rem" }}>Leave empty if they are still working.</div>}
              </div>
              <label>Comment</label>
              <textarea name="note" rows={4} defaultValue={adj.isNew ? "" : adj.note} />
            </div>
            <div className="tc-dfoot">
              {admin && !adj.isNew && (
                <button type="submit" formAction={deleteTimeEntry} formNoValidate className="danger tc-del"
                  onClick={(e) => { if (!window.confirm(`Delete this entire time entry for ${adj.name}? This also removes it from the logs and cannot be undone.`)) e.preventDefault(); }}>Delete</button>
              )}
              <button>Adjust</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
