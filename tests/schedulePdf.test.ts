import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseSchedulePdf, parseTimeRange } from "@/lib/schedulePdf";

describe("time range parsing", () => {
  it("handles the formats seen on the real schedule", () => {
    expect(parseTimeRange("08:30am-4:30pm")).toEqual({ startMin: 510, endMin: 990 });
    expect(parseTimeRange("4pm")).toBeNull();
    expect(parseTimeRange("04:30pm - 10:15pm")).toEqual({ startMin: 990, endMin: 1335 });
    expect(parseTimeRange("12pm-8pm")).toEqual({ startMin: 720, endMin: 1200 });
    expect(parseTimeRange("Break Coverage / As Needed")).toBeNull();
  });
});

describe("CREAM_Schedule.pdf (week of Nov 30 - Dec 6, 2026)", async () => {
  const [week] = await parseSchedulePdf(readFileSync(path.join(__dirname, "fixtures/CREAM_Schedule.pdf")));
  const find = (date: string, name: string, slot?: string) =>
    week.shifts.filter((s) => s.date === date && s.name === name && (!slot || s.slot === slot));

  it("reads the header", () => {
    expect(week.weekStart).toBe("2026-11-30");
    expect(week.weekEnd).toBe("2026-12-06");
    expect(week.warnings).toEqual([]);
  });
  it("reads the 8 employees with roles", () => {
    expect(week.employees.map((e) => `${e.name}:${e.jobTitle}`)).toEqual([
      "Kareem:Security", "Nia:BudTend.", "John W.:Security", "Tiff:BudTend.",
      "Aja:BudTend.", "Loren:Security", "John:Manager", "Heinrich:Manager",
    ]);
  });
  it("finds all 34 timed shifts plus the one text-only cell", () => {
    expect(week.shifts.filter((s) => s.startMin !== null)).toHaveLength(34);
    expect(week.shifts.filter((s) => s.startMin === null)).toHaveLength(1);
  });
  it("spot checks each day", () => {
    expect(find("2026-11-30", "Tiff", "SHIFT2")[0]).toMatchObject({ startMin: 660, endMin: 1170 }); // 11am-7:30pm
    expect(find("2026-12-01", "Kareem", "OPEN")[0]).toMatchObject({ startMin: 510, endMin: 990 }); // merged cell
    expect(find("2026-12-02", "Nia", "CLOSE")[0]).toMatchObject({ startMin: 840, endMin: 1335 });
    expect(find("2026-12-03", "Loren", "CLOSE")[0]).toMatchObject({ startMin: 990, endMin: 1335 }); // "04:30pm - 10:15pm"
    expect(find("2026-12-04", "John W.", "CLOSE")[0]).toMatchObject({ startMin: 900, endMin: 1395 }); // Friday ends 11:15pm
    expect(find("2026-12-05", "Heinrich", "OPEN")[0]).toMatchObject({ startMin: 510, endMin: 780 });
    expect(find("2026-12-06", "Aja", "CLOSE")[0]).toMatchObject({ startMin: 855, endMin: 1395 });
  });
  it("captures 'Break Coverage / As Needed' as a label", () => {
    expect(find("2026-12-06", "Heinrich", "SHIFT2")[0]).toMatchObject({ label: "Break Coverage / As Needed", startMin: null });
  });
  it("reads gray as unavailable and black as approved time off", () => {
    const m = (date: string, name: string) => week.markers.find((x) => x.date === date && x.name === name);
    expect(m("2026-11-30", "Kareem")).toMatchObject({ kind: "UNAVAILABLE", slots: ["OPEN", "SHIFT2", "CLOSE"] });
    expect(m("2026-12-02", "John W.")).toMatchObject({ kind: "TIME_OFF" });
    expect(m("2026-12-04", "Heinrich")).toMatchObject({ kind: "TIME_OFF" });
    expect(m("2026-12-05", "Kareem")).toMatchObject({ kind: "TIME_OFF" });
    expect(week.markers.filter((x) => x.kind === "TIME_OFF")).toHaveLength(6);
    expect(week.markers.filter((x) => x.kind === "UNAVAILABLE")).toHaveLength(16);
  });
});

describe("CREAM_Schedule_wk2.pdf (week of Nov 23 - 29, 2026) with a PTO day", async () => {
  const [week] = await parseSchedulePdf(readFileSync(path.join(__dirname, "fixtures/CREAM_Schedule_wk2.pdf")));
  it("reads the dark blue cells as PTO, separate from black time off", () => {
    expect(week.weekStart).toBe("2026-11-23");
    expect(week.warnings).toEqual([]);
    const pto = week.markers.filter((m) => m.kind === "PTO");
    expect(pto).toHaveLength(1);
    expect(pto[0]).toMatchObject({ date: "2026-11-28", name: "Tiff", slots: ["OPEN", "SHIFT2", "CLOSE"] });
    expect(week.markers.filter((m) => m.kind === "TIME_OFF").map((m) => `${m.date} ${m.name}`)).toEqual([
      "2026-11-25 John W.", "2026-11-26 John W.", "2026-11-26 Tiff", "2026-11-26 Loren", "2026-11-27 Tiff",
    ]);
  });
});

describe("a week that crosses New Year (Year: 2026 - 2027)", async () => {
  const [week] = await parseSchedulePdf(readFileSync(path.join(__dirname, "fixtures/CREAM_Schedule_newyear.pdf")));
  it("reads Dec 28 - Jan 3 across the two years", () => {
    expect(week.weekStart).toBe("2026-12-28");
    expect(week.weekEnd).toBe("2027-01-03");
    expect(week.warnings).toEqual([]);
    expect(week.employees.length).toBe(9);
    expect([...new Set(week.shifts.map((s) => s.date))].sort()).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });
  it("keeps Ericka's per-day roles", () => {
    const e = week.shifts.filter((s) => s.name === "Ericka");
    expect(new Set(e.map((s) => s.jobTitle)).size).toBeGreaterThan(1);
  });
});
