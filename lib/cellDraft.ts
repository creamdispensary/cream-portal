import { hmToMin, planCellOp, type CellOp } from "./cellops";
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

let seq = 0;
/** Apply one edit to an in-memory copy of the week's rows (used for the draft preview and for validation). Throws the planner's message if the edit isn't allowed. */
export function applyToRows(rows: ShiftRow[], body: CellBody, op: CellOp): ShiftRow[] {
  const same = (r: ShiftRow) => (body.userId && r.userId === body.userId) || r.nameOnSheet === body.name;
  const mine = rows.filter((r) => r.date === body.date && same(r));
  const plan = planCellOp(mine, op);
  const weekStart = mondayOf(body.date);
  const weekRows = rows.filter((r) => mondayOf(r.date) === weekStart);
  const known = weekRows.find(same);
  const col = known ? known.col : weekRows.reduce((m, r) => Math.max(m, r.col), -1) + 1;
  const kept = rows.filter((r) => !plan.deleteIds.includes(r.id));
  const added = plan.create.map((c): ShiftRow => ({ id: `draft-${++seq}`, date: body.date, userId: body.userId, nameOnSheet: body.name, jobTitle: known?.jobTitle ?? body.title, col, ...c }));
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
    default: return b.op;
  }
}
