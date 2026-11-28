"use client";
import { useState } from "react";
import { saveTimeEntry } from "@/app/manager/actions";

export type CardEntry = { id: string; inLabel: string; outLabel: string | null; totalLabel: string | null; inLocal: string; outLocal: string; note: string; edited: boolean };
export type Card = { id: string; name: string; totalLabel: string; ptoLabel: string; sickLabel: string; entries: CardEntry[] };

export default function TimeCardsView({ cards, returnTo }: { cards: Card[]; returnTo: string }) {
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({}); // everyone starts expanded
  const shown = cards.filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <input className="tc-search" type="search" placeholder="Search by name…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search by name" />
      {shown.length === 0 && <p className="muted">No employees match.</p>}
      {shown.map((c) => (
        <div className="tc-card" key={c.id}>
          <div className="tc-head"><strong>{c.name}</strong><span className="tc-totals"><span className="tc-total">Total: {c.totalLabel}</span><span>PTO: {c.ptoLabel}</span><span>Sick time: {c.sickLabel}</span></span></div>
          <button type="button" className="ghost tc-toggle" aria-expanded={!collapsed[c.id]} onClick={() => setCollapsed({ ...collapsed, [c.id]: !collapsed[c.id] })}>
            {collapsed[c.id] ? `▸ Show entries (${c.entries.length})` : "▾ Collapse entries"}
          </button>
          {!collapsed[c.id] && <table className="tc-table">
            <thead><tr><th>Clocked in</th><th>Clocked out</th><th>Total</th><th className="tc-act">Actions</th></tr></thead>
            <tbody>
              {c.entries.length === 0 && <tr><td colSpan={4} className="muted">No shifts in this range.</td></tr>}
              {c.entries.map((e) => (
                <FragmentRow key={e.id} e={e} open={editing === e.id} toggle={() => setEditing(editing === e.id ? null : e.id)} returnTo={returnTo} />
              ))}
            </tbody>
          </table>}
          {!collapsed[c.id] && <details className="edit"><summary>Add a missed punch for {c.name}</summary>
            <form action={saveTimeEntry}>
              <input type="hidden" name="userId" value={c.id} /><input type="hidden" name="returnTo" value={returnTo} />
              <div className="grid2">
                <div><label>Clock in</label><input type="datetime-local" name="clockIn" required /></div>
                <div><label>Clock out</label><input type="datetime-local" name="clockOut" /></div>
              </div>
              <label>Note</label><input name="note" style={{ width: "100%" }} />
              <p><button>Add</button></p>
            </form>
          </details>}
        </div>
      ))}
    </>
  );
}

function FragmentRow({ e, open, toggle, returnTo }: { e: CardEntry; open: boolean; toggle: () => void; returnTo: string }) {
  return (
    <>
      <tr>
        <td>{e.inLabel}</td>
        <td>{e.outLabel ?? <em className="muted">still clocked in</em>}</td>
        <td>{e.totalLabel ?? "—"}</td>
        <td className="tc-act">
          <button type="button" className="tc-pencil" onClick={toggle} aria-label="Edit this entry" title={e.edited ? "Edit (already edited)" : "Edit"}>✎</button>
        </td>
      </tr>
      {open && (
        <tr><td colSpan={4}>
          <form action={saveTimeEntry} className="tc-edit">
            <input type="hidden" name="id" value={e.id} /><input type="hidden" name="returnTo" value={returnTo} />
            <div className="grid2">
              <div><label>Clock in</label><input type="datetime-local" name="clockIn" defaultValue={e.inLocal} required /></div>
              <div><label>Clock out (empty if still working)</label><input type="datetime-local" name="clockOut" defaultValue={e.outLocal} /></div>
            </div>
            <label>Note</label><input name="note" defaultValue={e.note} style={{ width: "100%" }} />
            <p><button>Save</button> <button type="button" className="ghost" onClick={toggle}>Cancel</button></p>
          </form>
        </td></tr>
      )}
    </>
  );
}
