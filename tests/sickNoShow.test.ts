import { describe, expect, it } from "vitest";
import { applyMarks, applyToRows, describeBody, markHours, parseCellBody, type ShiftRow } from "@/lib/cellDraft";
import { planCellOp } from "@/lib/cellops";
import { buildWeek, type SickIn } from "@/lib/week";

const D = "2026-12-07"; // a Monday
const row = (slot: string, s: number | null, e: number | null, label = "", id = slot): ShiftRow =>
  ({ id, date: D, userId: "u1", nameOnSheet: "Ana", jobTitle: "BudTend.", slot, startMin: s, endMin: e, label, col: 0 });
const body = (op: string, slot: string) => ({ date: D, name: "Ana", userId: "u1", title: "BudTend.", slot, op });
const parse = (op: string, slot: string) => { const p = parseCellBody(body(op, slot)); if (!p.ok) throw new Error(p.error); return p; };

describe("sick and no show ops", () => {
  it("are accepted for a slot or the whole day, rejected otherwise", () => {
    expect(parseCellBody(body("sick", "OPEN")).ok).toBe(true);
    expect(parseCellBody(body("noshow", "ALL")).ok).toBe(true);
    expect(parseCellBody(body("unmark", "CLOSE")).ok).toBe(true);
    expect(parseCellBody(body("sick", "LUNCH")).ok).toBe(false);
  });
  it("never change the schedule rows themselves", () => {
    expect(planCellOp([], { op: "sick", slot: "OPEN" })).toEqual({ deleteIds: [], create: [] });
  });
});

describe("sick hours = the scheduled hours", () => {
  it("one shift", () => expect(markHours([row("OPEN", 9 * 60, 17 * 60)], { op: "sick", slot: "OPEN" })).toEqual([{ slot: "OPEN", hours: 8 }]));
  it("half hours", () => expect(markHours([row("OPEN", 9 * 60, 14 * 60 + 30)], { op: "sick", slot: "OPEN" })).toEqual([{ slot: "OPEN", hours: 5.5 }]));
  it("overnight shift", () => expect(markHours([row("CLOSE", 20 * 60, 26 * 60)], { op: "sick", slot: "CLOSE" })[0].hours).toBe(6));
  it("whole day adds a record per scheduled slot", () => {
    const r = markHours([row("OPEN", 540, 780), row("CLOSE", 900, 1200)], { op: "sick", slot: "ALL" });
    expect(r).toEqual([{ slot: "OPEN", hours: 4 }, { slot: "CLOSE", hours: 5 }]);
  });
  it("no show is 0 hours", () => expect(markHours([row("OPEN", 540, 1020)], { op: "noshow", slot: "OPEN" })).toEqual([{ slot: "OPEN", hours: 0 }]));
  it("sick needs times; a no show does not", () => {
    expect(() => markHours([row("OPEN", null, null, "Break Coverage")], { op: "sick", slot: "OPEN" })).toThrow(/start and end/);
    expect(markHours([row("OPEN", null, null, "Break Coverage")], { op: "noshow", slot: "OPEN" })).toEqual([{ slot: "OPEN", hours: 0 }]);
  });
  it("nothing scheduled there is an error", () => {
    expect(() => markHours([], { op: "sick", slot: "OPEN" })).toThrow(/no scheduled shift/);
    expect(() => markHours([row("OPEN", null, null, "TIME_OFF")], { op: "noshow", slot: "OPEN" })).toThrow();
  });
  it("is checked when the edit is staged", () => {
    const p = parse("sick", "SHIFT2");
    expect(() => applyToRows([row("OPEN", 540, 1020)], p.body, p.op)).toThrow(/no scheduled shift/);
  });
});

describe("draft preview of marks", () => {
  it("staged sick shows as a green sick cell with the hours, keeping the shift", () => {
    const p = parse("sick", "OPEN");
    const rows = [row("OPEN", 540, 1020)];
    const marks = applyMarks([], rows, p.body, p.op);
    expect(marks).toMatchObject([{ kind: "SICK", slot: "OPEN", hours: 8 }]);
    const week = buildWeek({ weekStart: D, rows, timeOff: [], sick: marks, viewer: { userId: "m", name: "Boss", manager: true } });
    const cell = week.days[0].cells[week.people[0].key][0];
    expect(cell.k).toBe("sick");
    expect(cell.sid).toBe("OPEN");
    expect(cell.hrs).toBe(8);
  });
  it("staged no show shows as no show", () => {
    const p = parse("noshow", "OPEN");
    const rows = [row("OPEN", 540, 1020)];
    const week = buildWeek({ weekStart: D, rows, timeOff: [], sick: applyMarks([], rows, p.body, p.op) });
    expect(week.days[0].cells[week.people[0].key][0].k).toBe("noshow");
  });
  it("a later sick replaces an earlier no show on the same shift", () => {
    const rows = [row("OPEN", 540, 1020)];
    const a = parse("noshow", "OPEN"); const b = parse("sick", "OPEN");
    const m = applyMarks(applyMarks([], rows, a.body, a.op), rows, b.body, b.op);
    expect(m).toHaveLength(1);
    expect(m[0].kind).toBe("SICK");
  });
  it("unmark, clear and day off remove a live mark", () => {
    const live: SickIn[] = [{ id: "s1", date: D, userId: "u1", name: "Ana", kind: "SICK", slot: "OPEN", hours: 8 }];
    for (const op of ["unmark", "clear"]) { const p = parse(op, "OPEN"); expect(applyMarks(live, [row("OPEN", 540, 1020)], p.body, p.op)).toEqual([]); }
    const rest = parseCellBody({ ...body("rest", ""), op: "rest" }); if (!rest.ok) throw new Error();
    expect(applyMarks(live, [], rest.body, rest.op)).toEqual([]);
  });
  it("changing the shift length updates the sick hours", () => {
    const live: SickIn[] = [{ id: "s1", date: D, userId: "u1", name: "Ana", kind: "SICK", slot: "OPEN", hours: 8 }];
    const p = parseCellBody({ ...body("shift", "OPEN"), start: "09:00", end: "13:00" }); if (!p.ok) throw new Error();
    expect(applyMarks(live, [row("OPEN", 540, 1020)], p.body, p.op)[0].hours).toBe(4);
  });
  it("other people's marks are left alone", () => {
    const live: SickIn[] = [{ id: "s2", date: D, userId: "u2", name: "Ben", kind: "SICK", slot: "OPEN", hours: 8 }];
    const p = parse("unmark", "OPEN");
    expect(applyMarks(live, [], p.body, p.op)).toHaveLength(1);
  });
});

describe("wording", () => {
  it("describes the staged change", () => {
    expect(describeBody(body("sick", "OPEN"))).toContain("sick (green)");
    expect(describeBody(body("noshow", "ALL"))).toBe("whole day: no show");
  });
});

describe("editing a hybrid employee's day keeps that day's role", () => {
  const parseSet = (extra: object) => { const p = parseCellBody({ date: D, name: "Ana", userId: "u1", title: "Security", op: "shift", slot: "SHIFT2", start: "12:00", end: "20:00", ...extra }); if (!p.ok) throw new Error(p.error); return p; };
  it("a new shift on a day she is already Security stays Security, even if the rest of the week says BudTend.", () => {
    const p = parseSet({});
    const rows = [{ ...row("OPEN", 540, 1020), jobTitle: "Security" }, { ...row("OPEN", 540, 1020, "", "o2"), date: "2026-12-08", jobTitle: "BudTend." }];
    const out = applyToRows(rows, p.body, p.op);
    expect(out.filter((r) => r.date === D).every((r) => r.jobTitle === "Security")).toBe(true);
  });
  it("a day with no shift yet takes the role sent from the board", () => {
    const p = parseSet({});
    const out = applyToRows([{ ...row("OPEN", 540, 1020, "", "o2"), date: "2026-12-08", jobTitle: "BudTend." }], p.body, p.op);
    expect(out.find((r) => r.date === D)!.jobTitle).toBe("Security");
  });
});
