import { hmToMin, planCellOp, shiftHours, SLOT_NAMES, type CellOp } from "./cellops";
import type { SickIn } from "./week";
import { isValidDate, mondayOf } from "./time";

export type CellBody = { date: string; name: string; userId: string | null; title: string; slot: string; op: string; start?: string; end?: string; label?: string; hours?: number };
export type ShiftRow = { id: string; date: string; userId: string | null; nameOnSheet: string; jobTitle: string; slot: string; startMin: number | null; endMin: number | null; label: string; col: number };

/** Validate one edit request from the weekly editor. */
export function parseCellBody(b: any): { ok: true; body: CellBody; op: CellOp } | { ok: false; error: string } {
  if (!b || !isValidDate(String(b.date))) return { ok: false, error: "Bad request." };
  const name = String(b.name ?? "").trim();
  if (!name) return { ok: false, error: "Missing employee." };
  const slot = String(b.slot ?? "");
  let op: CellOp;
  switch (b.op) {
    case "shift": {
      const start = hmToMin(String(b.start ?? ""));
      const end = hmToMin(String(b.end ?? ""));
      if (start === null || end === null) return { ok: false, error: "Enter a start and an end time." };
      op = { op: "shift", slot, start, end };
      break;
    }
    case "note": op = { op: "note", slot, label: String(b.label ?? "") }; break;
    case "off": case "pto": case "clear": op = { op: b.op, slot }; break;
    case "rest": op = { op: "rest" }; break;
    case "sick": case "noshow": case "unmark":
      if (slot !== "ALL" && !SLOT_NAMES.includes(slot)) return { ok: false, error: "Pick Open, Shift 2, or Close." };
      op = { op: b.op, slot };
      break;
    default: return { ok: false, error: "Unknown edit." };
  }
  let hours: number | undefined;
  if (b.op === "pto") {
    hours = Number(b.hours);
    if (!(hours > 0 && hours <= 24)) return { ok: false, error: "Enter the PTO hours (between 0.25 and 24)." };
  }
  return {
    ok: true,
    op,
    body: { date: String(b.date), name, userId: b.userId ? String(b.userId) : null, title: String(b.title ?? ""), slot, op: String(b.op), start: b.start ? String(b.start) : undefined, end: b.end ? String(b.end) : undefined, label: b.label !== undefined ? String(b.label) : undefined, hours },
  };
}

const isMarkerRow = (r: { label: string }) => ["TIME_OFF", "PTO", "UNAVAILABLE"].includes(r.label);

/**
 * The shifts a sick / no show mark covers and the hours each one is worth.
 * Sick pays the scheduled hours, so the shift needs times; a no show only needs a scheduled shift.
 */
export function markHours(mine: { slot: string; label: string; startMin: number | null; endMin: number | null }[], op: { op: "sick" | "noshow"; slot: string }): { slot: string; hours: number }[] {
  const slots = op.slot === "ALL" ? SLOT_NAMES : [op.slot];
  const out: { slot: string; hours: number }[] = [];
  for (const slot of slots) {
    const rows = mine.filter((r) => r.slot === slot && !isMarkerRow(r));
    if (rows.length === 0) continue;
    const hours = rows.reduce((t, r) => t + (shiftHours(r.startMin, r.endMin) ?? 0), 0);
    if (op.op === "sick" && hours <= 0) {
      if (op.slot !== "ALL") throw new Error("That shift has no start and end time, so the sick hours can't be worked out. Give it times first.");
      continue;
    }
    out.push({ slot, hours: op.op === "sick" ? Math.round(hours * 100) / 100 : 0 });
  }
  if (out.length === 0) throw new Error(op.slot === "ALL" ? "This person has no scheduled shift on that day to mark." : "There is no scheduled shift in that spot to mark.");
  return out;
}

/** The sick / no show marks the board should show once one staged edit is applied (used by the draft preview). */
export function applyMarks(marks: SickIn[], rowsBefore: ShiftRow[], body: CellBody, op: CellOp): SickIn[] {
  const same = (x: { userId?: string | null; name: string }) => (body.userId && x.userId === body.userId) || x.name === body.name;
  const slots = "slot" in op && op.slot !== "ALL" ? [op.slot] : SLOT_NAMES;
  const covers = (m: SickIn) => m.date === body.date && same(m) && (op.op === "rest" || m.slot === "" || slots.includes(m.slot ?? ""));
  if (op.op === "sick" || op.op === "noshow") {
    const mine = rowsBefore.filter((r) => r.date === body.date && ((body.userId && r.userId === body.userId) || r.nameOnSheet === body.name));
    let hrs: { slot: string; hours: number }[];
    try { hrs = markHours(mine, op); } catch { return marks; }
    const kept = marks.filter((m) => !(m.date === body.date && same(m) && (m.slot === "" || hrs.some((h) => h.slot === m.slot))));
    return [...kept, ...hrs.map((h, i): SickIn => ({ id: `draft-mark-${body.date}-${h.slot}-${i}`, date: body.date, userId: body.userId ?? body.name, name: body.name, kind: op.op === "sick" ? "SICK" : "NO_SHOW", slot: h.slot, hours: h.hours }))];
  }
  if (op.op === "shift") return marks.map((m) => (covers(m) && m.kind === "SICK" && m.slot ? { ...m, hours: shiftHours(op.start, op.end <= op.start ? op.end + 1440 : op.end) ?? m.hours } : m));
  return marks.filter((m) => !covers(m)); // clear, rest, off, pto, note, unmark: the old marks no longer apply
}

let seq = 0;
/** Apply one edit to an in-memory copy of the week's rows (used for the draft preview and for validation). Throws the planner's message if the edit isn't allowed. */
export function applyToRows(rows: ShiftRow[], body: CellBody, op: CellOp): ShiftRow[] {
  const same = (r: ShiftRow) => (body.userId && r.userId === body.userId) || r.nameOnSheet === body.name;
  const mine = rows.filter((r) => r.date === body.date && same(r));
  const plan = planCellOp(mine, op);
  if (op.op === "sick" || op.op === "noshow") markHours(mine, op); // throws if there is no scheduled shift to mark
  const weekStart = mondayOf(body.date);
  const weekRows = rows.filter((r) => mondayOf(r.date) === weekStart);
  const known = weekRows.find(same);
  const col = known ? known.col : weekRows.reduce((m, r) => Math.max(m, r.col), -1) + 1;
  const kept = rows.filter((r) => !plan.deleteIds.includes(r.id));
  const added = plan.create.map((c): ShiftRow => ({ id: `draft-${++seq}`, date: body.date, userId: body.userId, nameOnSheet: body.name, jobTitle: mine.find((r) => r.jobTitle)?.jobTitle || body.title || known?.jobTitle || "", col, ...c }));
  return [...kept, ...added];
}

const SLOT = { OPEN: "Open", SHIFT2: "Shift 2", CLOSE: "Close" } as Record<string, string>;
const t12 = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
};
export function describeBody(b: CellBody): string {
  const slot = SLOT[b.slot] ?? b.slot;
  switch (b.op) {
    case "shift": return `${slot}: shift ${b.start ? t12(b.start) : "?"} to ${b.end ? t12(b.end) : "?"}`;
    case "note": return `${slot}: note "${b.label ?? ""}"`;
    case "off": return `${slot}: requested off`;
    case "pto": return `${slot}: PTO (${b.hours} hrs)`;
    case "clear": return `${slot}: cleared`;
    case "rest": return "whole day: day off (gray)";
    case "sick": return `${b.slot === "ALL" ? "whole day" : slot}: sick (green), paid for the scheduled hours`;
    case "noshow": return `${b.slot === "ALL" ? "whole day" : slot}: no show`;
    case "unmark": return `${b.slot === "ALL" ? "whole day" : slot}: sick / no show mark removed`;
    default: return b.op;
  }
}
