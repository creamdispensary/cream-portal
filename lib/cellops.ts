/** Live edits to one cell of the posted schedule (one person, one day, one of Open / Shift 2 / Close). */
export const MARKERS = ["TIME_OFF", "PTO", "UNAVAILABLE"] as const;
const isMarker = (label: string) => (MARKERS as readonly string[]).includes(label);

export type RowLite = { id: string; slot: string; label: string; startMin: number | null; endMin: number | null };
export type CellOp =
  | { op: "shift"; slot: string; start: number; end: number; label?: string } // add or replace the shift in this slot
  | { op: "note"; slot: string; label: string } // a shift without times, e.g. "Break Coverage"
  | { op: "off"; slot: string } // approved time off (black)
  | { op: "pto"; slot: string } // time off using PTO (dark blue)
  | { op: "clear"; slot: string } // remove whatever is in this slot
  | { op: "rest" } // whole day off (gray)
  | { op: "sick"; slot: string } // called out sick (green): paid for the scheduled hours. slot "ALL" = every shift that day
  | { op: "noshow"; slot: string } // no show (0 hours). slot "ALL" = every shift that day
  | { op: "unmark"; slot: string }; // take a sick / no show / PTO mark off again but keep the shift

export type NewRow = { slot: string; startMin: number | null; endMin: number | null; label: string };
export type CellPlan = { deleteIds: string[]; create: NewRow[] };

export const SLOT_NAMES = ["OPEN", "SHIFT2", "CLOSE"];
export const MARK_OPS = ["sick", "noshow", "unmark"];

/** `rows` = this person's existing rows for the day. Returns what to delete and what to create. */
export function planCellOp(rows: RowLite[], o: CellOp): CellPlan {
  const inSlot = (r: RowLite, slot: string) => r.slot === slot;
  const grayRows = rows.filter((r) => r.label === "UNAVAILABLE");

  // marks live in the sick/no-show records, not in the schedule rows, so the shift itself stays as it is
  if (o.op === "sick" || o.op === "noshow" || o.op === "unmark") {
    if (o.slot !== "ALL" && !SLOT_NAMES.includes(o.slot)) throw new Error("Pick Open, Shift 2, or Close.");
    return { deleteIds: [], create: [] };
  }
  if (o.op === "rest") return { deleteIds: rows.map((r) => r.id), create: [{ slot: "OPEN", startMin: null, endMin: null, label: "UNAVAILABLE" }] };

  if (!SLOT_NAMES.includes(o.slot)) throw new Error("Pick Open, Shift 2, or Close.");
  const clearSlot = rows.filter((r) => inSlot(r, o.slot) && r.label !== "UNAVAILABLE").map((r) => r.id);

  if (o.op === "clear") return { deleteIds: [...new Set([...clearSlot, ...grayRows.map((r) => r.id)])], create: [] };

  // anything that puts something in the slot also lifts a whole-day gray block
  const base = [...new Set([...clearSlot, ...grayRows.map((r) => r.id)])];
  if (o.op === "off") return { deleteIds: base, create: [{ slot: o.slot, startMin: null, endMin: null, label: "TIME_OFF" }] };
  if (o.op === "pto") return { deleteIds: base, create: [{ slot: o.slot, startMin: null, endMin: null, label: "PTO" }] };
  if (o.op === "note") {
    const label = o.label.trim().slice(0, 100);
    if (!label || isMarker(label)) throw new Error("Enter a note.");
    return { deleteIds: base, create: [{ slot: o.slot, startMin: null, endMin: null, label }] };
  }
  if (!Number.isInteger(o.start) || !Number.isInteger(o.end) || o.start < 0 || o.start >= 1440 || o.end < 0 || o.end > 2880) throw new Error("Enter a start and an end time.");
  if (o.start === o.end) throw new Error("Start and end can't be the same time.");
  return { deleteIds: base, create: [{ slot: o.slot, startMin: o.start, endMin: o.end <= o.start ? o.end + 1440 : o.end, label: "" }] };
}

export const hmToMin = (s: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Paid hours for one scheduled shift, to two decimals; null if the shift has no times. */
export function shiftHours(startMin: number | null, endMin: number | null): number | null {
  if (startMin === null || endMin === null || endMin <= startMin) return null;
  return Math.round(((endMin - startMin) / 60) * 100) / 100;
}
