import { personKey } from "./dayoff";
import { normalizeShifts } from "./shifts";
import { addDays, minutesToLabel } from "./time";

export const SLOTS = ["OPEN", "SHIFT2", "CLOSE"] as const;
export type SlotName = (typeof SLOTS)[number];
const MID_TO_SLOT = { OPEN: 0, MID: 1, CLOSE: 2 } as const;

/** Extra facts every cell can carry so the board can be clicked and edited. */
export type CellBase = {
  sid?: string; // id of the scheduled shift this cell shows (or replaced with a mark)
  sm?: number | null; // start / end minutes of that shift
  em?: number | null;
  hrs?: number; // length of that shift in hours
  mark?: string; // id of the sick / PTO / no-show / requested-off record applied to this shift
};

/** One cell on the board: a person on one day in one slot row (Open / Shift 2 / Close). */
export type Cell = CellBase &
  (
    | { k: "empty" }
    | { k: "rest" } // regular day off (gray on the PDF)
    | { k: "work"; a?: string; b?: string; text?: string } // a/b = "8:30am" / "2pm"; text for notes like "Break Coverage"
    | { k: "off"; tip?: string } // approved time off (black)
    | { k: "pto"; tip?: string } // time off using PTO (dark blue); only the employee and managers see this
    | { k: "pending"; tip?: string }
    | { k: "sick"; tip?: string }
    | { k: "noshow"; tip?: string }
  );

export type WeekPerson = { key: string; name: string; title: string; userId: string | null };
/** `titles` = the role each person is working THAT day (from the schedule), so a hybrid employee can be Security one day and BudTend the next. */
export type WeekDay = { date: string; posted: boolean; cells: Record<string, Cell[]>; titles?: Record<string, string> };

const OFF_MARKS = new Set(["TIME_OFF", "PTO", "UNAVAILABLE"]);

export type SchedRowIn = {
  id?: string;
  date: string;
  userId: string | null;
  nameOnSheet: string;
  jobTitle: string;
  slot: string;
  startMin: number | null;
  endMin: number | null;
  label: string;
  col: number;
};
export type TimeOffIn = { date: string; shift: string; status: "PENDING" | "APPROVED"; userId: string; name: string; reason?: string; note?: string; usePto?: boolean };
export type Viewer = { userId: string; name: string; manager: boolean };
/** A sick / PTO / no-show / requested-off record. slot "" means the whole day. */
export type SickIn = { id?: string; date: string; userId: string; name: string; kind?: string; slot?: string; hours?: number };

const slotIndex = (slot: string) => Math.max(0, SLOTS.indexOf(slot as SlotName));

/** Which of the three slot rows a stored time-off value covers ("FULL", "OPEN,CLOSE", old single values...). */
export function slotsForShift(stored: string): number[] {
  const n = normalizeShifts(stored);
  if (n === null) return [0, 1, 2];
  if (n === "FULL") return [0, 1, 2];
  return n.split(",").map((c) => MID_TO_SLOT[c as keyof typeof MID_TO_SLOT]);
}

export function buildWeek(input: {
  weekStart: string; // Monday
  rows: SchedRowIn[];
  timeOff: TimeOffIn[]; // already filtered to what the viewer may see
  sick: SickIn[]; // already filtered (managers only)
  viewer?: Viewer; // who is looking: PTO is only shown as PTO to managers and to the employee it belongs to
}): { people: WeekPerson[]; days: WeekDay[] } {
  const { weekStart, rows, timeOff, sick, viewer } = input;
  const sameName = (a: string, b: string) => {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x === y || x.split(" ")[0] === y || y.split(" ")[0] === x;
  };
  const seesPto = (userId: string | null, name: string) => Boolean(viewer && (viewer.manager || (userId !== null && userId === viewer.userId) || sameName(name, viewer.name)));
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const people = new Map<string, WeekPerson & { col: number }>();
  const known = (p: { userId: string | null }, id: string | null) => p.userId ?? id;

  for (const r of rows) {
    const key = personKey(r.userId, r.nameOnSheet);
    const cur = people.get(key);
    if (!cur) people.set(key, { key, name: r.nameOnSheet, title: r.jobTitle, userId: r.userId, col: r.col });
    else {
      cur.userId = known(cur, r.userId);
      if (!cur.title && r.jobTitle) cur.title = r.jobTitle;
      cur.col = Math.min(cur.col, r.col);
    }
  }
  // Requests are keyed by account; the sheet may only know a name. Match on the account first, then the name.
  const byName = new Map([...people.values()].map((p) => [p.name.toLowerCase(), p.key]));
  const keyFor = (t: { userId: string; name: string }) => {
    const k = personKey(t.userId, t.name);
    if (people.has(k)) return k;
    const alias = byName.get(t.name.toLowerCase()) ?? byName.get(t.name.toLowerCase().split(" ")[0]);
    return alias ?? k;
  };
  // someone with time off (or sick) who is not on this week's sheet still gets a column, at the end
  for (const t of [...timeOff, ...sick]) {
    const key = keyFor(t);
    if (!people.has(key)) people.set(key, { key, name: t.name, title: "", userId: t.userId, col: 1000 });
  }
  const list = [...people.values()].sort((a, b) => a.col - b.col || a.name.localeCompare(b.name));

  const days: WeekDay[] = dates.map((date) => {
    const dayRows = rows.filter((r) => r.date === date);
    const posted = dayRows.length > 0;
    const cells: Record<string, Cell[]> = {};
    const titles: Record<string, string> = {};
    for (const p of list) {
      const mine = dayRows.filter((r) => personKey(r.userId, r.nameOnSheet) === p.key);
      const worked = [...new Set(mine.filter((r) => !OFF_MARKS.has(r.label) && r.jobTitle).map((r) => r.jobTitle))];
      titles[p.key] = worked.length ? worked.join(" / ") : p.title;
      const row: Cell[] = [{ k: "empty" }, { k: "empty" }, { k: "empty" }];
      let working = false;
      for (const r of mine) {
        const i = slotIndex(r.slot);
        if (r.label === "TIME_OFF") row[i] = { k: "off", tip: "Time off (posted schedule)" };
        else if (r.label === "PTO") row[i] = seesPto(r.userId, r.nameOnSheet) ? { k: "pto", tip: "PTO applied" } : { k: "off", tip: "Time off (posted schedule)" };
        else if (r.label === "UNAVAILABLE") continue; // handled as a regular day off below
        else {
          working = true;
          const ref = { sid: r.id, sm: r.startMin, em: r.endMin, hrs: r.startMin !== null && r.endMin !== null ? Math.round(((r.endMin - r.startMin) / 60) * 100) / 100 : undefined };
          row[i] =
            r.startMin !== null && r.endMin !== null
              ? { k: "work", a: minutesToLabel(r.startMin), b: minutesToLabel(r.endMin % 1440), ...ref }
              : { k: "work", text: r.label, ...ref };
        }
      }
      const hasOff = row.some((c) => c.k === "off" || c.k === "pto");
      if (posted && !working && !hasOff) for (let i = 0; i < 3; i++) row[i] = { k: "rest" };
      cells[p.key] = row;
    }
    // approved / pending requests on top of the posted schedule
    for (const t of timeOff.filter((x) => x.date === date)) {
      const row = cells[keyFor(t)];
      if (!row) continue;
      for (const i of slotsForShift(t.shift)) {
        if (t.status === "APPROVED")
          row[i] = t.usePto && seesPto(t.userId, t.name)
            ? { k: "pto", tip: ["PTO applied", t.reason, t.note].filter(Boolean).join(" · ") }
            : { k: "off", tip: [t.reason, t.note].filter(Boolean).join(" · ") || "Approved time off" };
        else if (row[i].k !== "off" && row[i].k !== "pto") row[i] = { k: "pending", tip: [t.reason, t.note].filter(Boolean).join(" · ") || "Pending request" };
      }
    }
    for (const s of sick.filter((x) => x.date === date)) {
      const row = cells[keyFor(s)];
      if (!row) continue;
      const kind = s.kind ?? "SICK";
      const slots = s.slot ? [slotIndex(s.slot)] : [0, 1, 2];
      for (const i of slots) {
        const keep = { sid: row[i].sid, sm: row[i].sm, em: row[i].em, hrs: row[i].hrs, mark: s.id };
        const h = s.hours ? `${s.hours}h` : "";
        if (kind === "PTO") row[i] = seesPto(s.userId, s.name) ? { k: "pto", tip: `PTO applied${h ? ` (${h})` : ""}`, ...keep } : { k: "off", tip: "Time off", ...keep };
        else if (kind === "NO_SHOW") row[i] = { k: "noshow", tip: "No show", ...keep };
        else if (kind === "REQUESTED_OFF") row[i] = { k: "off", tip: "Requested off", ...keep };
        else row[i] = { k: "sick", tip: `Called out sick${h ? ` (${h})` : ""}`, ...keep };
      }
    }
    return { date, posted, cells, titles };
  });

  return { people: list.map(({ key, name, title, userId }) => ({ key, name, title, userId })), days };
}
