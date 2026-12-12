import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseSchedulePdf } from "../lib/schedulePdf";
import { buildWeek, slotsForShift, type SchedRowIn } from "../lib/week";

async function rowsFromPdf(file = "CREAM_Schedule_wk1.pdf"): Promise<SchedRowIn[]> {
  const data = fs.readFileSync(path.join(__dirname, "fixtures", file));
  const [w] = await parseSchedulePdf(new Uint8Array(data));
  const col = (n: string) => Math.max(0, w.employees.findIndex((e) => e.name === n));
  const title = (n: string) => w.employees.find((e) => e.name === n)?.jobTitle ?? "";
  const out: SchedRowIn[] = [];
  for (const s of w.shifts) out.push({ date: s.date, userId: null, nameOnSheet: s.name, jobTitle: s.jobTitle, slot: s.slot, startMin: s.startMin, endMin: s.endMin, label: s.label, col: col(s.name) });
  for (const m of w.markers)
    for (const slot of m.kind === "TIME_OFF" || m.kind === "PTO" ? m.slots : [m.slots[0]])
      out.push({ date: m.date, userId: null, nameOnSheet: m.name, jobTitle: title(m.name), slot, startMin: null, endMin: null, label: m.kind, col: col(m.name) });
  return out;
}
const kinds = (cells: { k: string }[]) => cells.map((c) => c.k).join(",");

describe("slotsForShift", () => {
  it("maps stored values to slot rows", () => {
    expect(slotsForShift("FULL")).toEqual([0, 1, 2]);
    expect(slotsForShift("OPEN,CLOSE")).toEqual([0, 2]);
    expect(slotsForShift("MID")).toEqual([1]);
    expect(slotsForShift("OPEN,MID,CLOSE")).toEqual([0, 1, 2]);
  });
});

describe("buildWeek on the real schedule", () => {
  it("keeps PDF column order and job titles", async () => {
    const wk = buildWeek({ weekStart: "2026-11-30", rows: await rowsFromPdf(), timeOff: [], sick: [] });
    expect(wk.people.map((p) => p.name)).toEqual(["Kareem", "Nia", "John W.", "Tiff", "Aja", "Loren", "John", "Heinrich"]);
    expect(wk.people[0].title).toBe("Security");
    expect(wk.people[1].title).toBe("BudTend.");
  });

  it("Dec 1 has no black cells: gray for Aja/Loren/Heinrich, shifts in the right slot rows", async () => {
    const wk = buildWeek({ weekStart: "2026-11-30", rows: await rowsFromPdf(), timeOff: [], sick: [] });
    const d = wk.days.find((x) => x.date === "2026-12-01")!;
    expect(Object.values(d.cells).flat().some((c) => c.k === "off")).toBe(false);
    expect(kinds(d.cells["n:Aja"])).toBe("rest,rest,rest");
    expect(kinds(d.cells["n:Heinrich"])).toBe("rest,rest,rest");
    expect(d.cells["n:Kareem"][0]).toMatchObject({ k: "work", a: "8:30am", b: "2pm" });
    expect(d.cells["n:Nia"][1]).toMatchObject({ k: "work", a: "12pm", b: "8pm" });
    expect(d.cells["n:John"][2]).toMatchObject({ k: "work", a: "5pm", b: "10:15pm" });
  });

  it("Dec 5: Kareem is off for Open and Shift 2 but works Close; Nia is off all day", async () => {
    const wk = buildWeek({ weekStart: "2026-11-30", rows: await rowsFromPdf(), timeOff: [], sick: [] });
    const d = wk.days.find((x) => x.date === "2026-12-05")!;
    expect(kinds(d.cells["n:Kareem"])).toBe("off,off,work");
    expect(d.cells["n:Kareem"][2]).toMatchObject({ k: "work", a: "6pm", b: "11:15pm" });
    expect(kinds(d.cells["n:Nia"])).toBe("off,off,off");
    expect(kinds(d.cells["n:Loren"])).toBe("rest,rest,rest");
  });

  it("black cells on other days do not leak onto Dec 1", async () => {
    const wk = buildWeek({ weekStart: "2026-11-30", rows: await rowsFromPdf(), timeOff: [], sick: [] });
    const offDays = wk.days.filter((d) => Object.values(d.cells).flat().some((c) => c.k === "off")).map((d) => d.date);
    expect(offDays).toEqual(["2026-12-02", "2026-12-04", "2026-12-05", "2026-12-06"]);
  });

  it("approved requests turn slots black, pending ones amber, sick red", async () => {
    const wk = buildWeek({
      weekStart: "2026-11-30",
      rows: await rowsFromPdf(),
      timeOff: [
        { date: "2026-12-01", shift: "FULL", status: "APPROVED", userId: "u1", name: "Tiff" },
        { date: "2026-12-03", shift: "OPEN", status: "PENDING", userId: "u2", name: "Aja" },
      ],
      sick: [{ date: "2026-12-04", userId: "u3", name: "John" }],
    });
    const d1 = wk.days.find((x) => x.date === "2026-12-01")!;
    expect(kinds(d1.cells["n:Tiff"])).toBe("off,off,off"); // matched to the sheet by name
    expect(kinds(wk.days.find((x) => x.date === "2026-12-03")!.cells["n:Aja"])).toBe("pending,empty,empty");
    expect(kinds(wk.days.find((x) => x.date === "2026-12-04")!.cells["n:John"])).toBe("sick,sick,sick");
    expect(wk.people.length).toBe(8); // no duplicate columns
  });

  it("a person off the sheet still gets a column", () => {
    const wk = buildWeek({ weekStart: "2026-11-30", rows: [], timeOff: [{ date: "2026-12-01", shift: "MID", status: "APPROVED", userId: "u9", name: "Zed" }], sick: [] });
    expect(wk.people.map((p) => p.name)).toEqual(["Zed"]);
    expect(kinds(wk.days[1].cells["u9"])).toBe("empty,off,empty");
  });
});

describe("PTO days are only shown as PTO to managers and the employee", () => {
  const build = async (viewer?: { userId: string; name: string; manager: boolean }) =>
    buildWeek({ weekStart: "2026-11-23", rows: await rowsFromPdf("CREAM_Schedule_wk2.pdf"), timeOff: [], sick: [], viewer });
  const sat = (w: Awaited<ReturnType<typeof build>>, who: string) => kinds(w.days.find((d) => d.date === "2026-11-28")!.cells[`n:${who}`]);

  it("managers see PTO", async () => {
    expect(sat(await build({ userId: "m1", name: "Heinrich", manager: true }), "Tiff")).toBe("pto,pto,pto");
  });
  it("Tiff sees her own PTO day", async () => {
    expect(sat(await build({ userId: "u-tiff", name: "Tiff", manager: false }), "Tiff")).toBe("pto,pto,pto");
    expect(sat(await build({ userId: "u-tiff", name: "Tiff Smith", manager: false }), "Tiff")).toBe("pto,pto,pto"); // matched by first name
  });
  it("everyone else just sees black time off", async () => {
    expect(sat(await build({ userId: "u-nia", name: "Nia", manager: false }), "Tiff")).toBe("off,off,off");
    expect(sat(await build(), "Tiff")).toBe("off,off,off");
  });
  it("a PTO day is not turned into a regular day off", async () => {
    const w = await build({ userId: "u-nia", name: "Nia", manager: false });
    expect(Object.values(w.days.find((d) => d.date === "2026-11-28")!.cells["n:Tiff"]).some((c) => c.k === "rest")).toBe(false);
  });
  it("approved portal requests that use PTO follow the same rule", () => {
    const req = { date: "2026-12-01", shift: "FULL", status: "APPROVED" as const, userId: "u1", name: "Nia", usePto: true };
    const mgr = buildWeek({ weekStart: "2026-11-30", rows: [], timeOff: [req], sick: [], viewer: { userId: "m", name: "Boss", manager: true } });
    const other = buildWeek({ weekStart: "2026-11-30", rows: [], timeOff: [req], sick: [], viewer: { userId: "x", name: "Kareem", manager: false } });
    const own = buildWeek({ weekStart: "2026-11-30", rows: [], timeOff: [req], sick: [], viewer: { userId: "u1", name: "Nia", manager: false } });
    expect(kinds(mgr.days[1].cells["u1"])).toBe("pto,pto,pto");
    expect(kinds(own.days[1].cells["u1"])).toBe("pto,pto,pto");
    expect(kinds(other.days[1].cells["u1"])).toBe("off,off,off");
  });
});

describe("hybrid employees: the role can change from day to day", () => {
  const r = (date: string, jobTitle: string, slot = "OPEN"): SchedRowIn => ({ date, userId: "e1", nameOnSheet: "Ericka", jobTitle, slot, startMin: 540, endMin: 1020, label: "", col: 0 });
  const rows = [r("2026-12-14", "Security"), r("2026-12-15", "BudTend."), r("2026-12-16", "Security", "CLOSE"),
    { ...r("2026-12-17", "Security"), label: "TIME_OFF", startMin: null, endMin: null }];
  it("shows each day's own role, and the first role only as the fallback", () => {
    const wk = buildWeek({ weekStart: "2026-12-14", rows, timeOff: [], sick: [] });
    const t = (date: string) => wk.days.find((d) => d.date === date)!.titles!["e1"];
    expect(t("2026-12-14")).toBe("Security");
    expect(t("2026-12-15")).toBe("BudTend.");
    expect(t("2026-12-16")).toBe("Security");
    expect(t("2026-12-18")).toBe("Security"); // no shift that day: falls back to her first role of the week
  });
  it("a time-off marker does not decide the role of the day", () => {
    const wk = buildWeek({ weekStart: "2026-12-14", rows: [r("2026-12-14", "BudTend."), { ...r("2026-12-15", "Security"), label: "TIME_OFF", startMin: null, endMin: null }], timeOff: [], sick: [] });
    expect(wk.days.find((d) => d.date === "2026-12-15")!.titles!["e1"]).toBe("BudTend.");
  });
});
