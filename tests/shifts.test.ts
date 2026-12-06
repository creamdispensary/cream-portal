import { scheduleFileName } from "../lib/driveCore";
import { describe, expect, it } from "vitest";
import { computeDayOffs } from "@/lib/dayoff";
import { describeShifts, normalizeShifts } from "@/lib/shifts";

describe("shift wording", () => {
  it("full day", () => {
    expect(describeShifts("FULL")).toBe("Full Day");
    expect(describeShifts("OPEN,MID,CLOSE")).toBe("Full Day");
    expect(normalizeShifts("CLOSE,OPEN,MID")).toBe("FULL");
  });
  it("partial days and old single values", () => {
    expect(describeShifts("OPEN")).toBe("Opening");
    expect(describeShifts("CLOSE,OPEN")).toBe("Opening & Closing");
    expect(describeShifts("MID")).toBe("Mid-day");
  });
  it("rejects junk", () => {
    expect(normalizeShifts("")).toBeNull();
    expect(normalizeShifts("LUNCH")).toBeNull();
  });
});

describe("regular days off", () => {
  const rows = [
    { date: "2026-11-30", userId: "n", nameOnSheet: "Nia", label: "" },
    { date: "2026-12-01", userId: "k", nameOnSheet: "Kareem", label: "" },
    { date: "2026-11-30", userId: "k", nameOnSheet: "Kareem", label: "UNAVAILABLE" },
    { date: "2026-12-02", userId: "n", nameOnSheet: "Nia", label: "" },
  ];
  it("flags people on the week's schedule with no shift that day", () => {
    const r = computeDayOffs(rows, "2026-11-29", "2026-12-06", new Set());
    expect(r.map((x) => `${x.name}:${x.date}`).sort()).toEqual(["Kareem:2026-11-30", "Kareem:2026-12-02", "Nia:2026-12-01"]);
  });
  it("skips days with no posted schedule and days already covered by time off", () => {
    const r = computeDayOffs(rows, "2026-11-29", "2026-12-06", new Set(["k:2026-12-02"]));
    expect(r.find((x) => x.date === "2026-12-03")).toBeUndefined();
    expect(r.find((x) => x.name === "Kareem" && x.date === "2026-12-02")).toBeUndefined();
  });
});

describe("schedule file names in Drive", () => {
  it("follows the Month day-range (year) standard", () => {
    expect(scheduleFileName("2024-09-30", "2024-10-06")).toBe("Sept 30-Oct 6 (2024).pdf");
    expect(scheduleFileName("2026-09-14", "2026-09-20")).toBe("Sept 14-20 (2026).pdf");
    expect(scheduleFileName("2026-03-30", "2026-04-05")).toBe("Mar 30-Apr 5 (2026).pdf");
    expect(scheduleFileName("2026-12-28", "2027-01-03")).toBe("Dec 28-Jan 3 (2026-2027).pdf");
    expect(scheduleFileName("2026-11-02", "2026-11-15")).toBe("Nov 2-15 (2026).pdf");
  });
});
