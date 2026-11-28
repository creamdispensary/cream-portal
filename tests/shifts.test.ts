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
