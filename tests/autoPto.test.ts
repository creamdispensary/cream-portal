import { describe, expect, it } from "vitest";
import { planAutoPto } from "@/lib/autoPtoPlan";

const users = [{ id: "aja", name: "Aja", scheduleName: null }];
const pto = (date: string, slot = "OPEN") => ({ date, userId: null, nameOnSheet: "Aja", label: "PTO", slot });
const range = { start: "2026-11-23", end: "2026-11-29" };

describe("automatic PTO on blue days", () => {
  it("applies 8 hours on the day, once, even with several blue slots", () => {
    const p = planAutoPto([pto("2026-11-23"), pto("2026-11-23", "CLOSE")] as never, users, [], [], "2026-11-23", range);
    expect(p).toEqual([{ userId: "aja", date: "2026-11-23", hours: 8, kind: "PTO" }]);
  });
  it("waits until the day arrives", () => {
    expect(planAutoPto([pto("2026-11-25")] as never, users, [], [], "2026-11-24", range)).toEqual([]);
  });
  it("is skipped when she clocked in that day or a mark was already applied", () => {
    expect(planAutoPto([pto("2026-11-23")] as never, users, [], [{ userId: "aja", date: "2026-11-23" }], "2026-11-24", range)).toEqual([]);
    expect(planAutoPto([pto("2026-11-23")] as never, users, [{ userId: "aja", date: "2026-11-23" }], [], "2026-11-24", range)).toEqual([]);
  });
  it("ignores other labels and unlinked names", () => {
    expect(planAutoPto([{ ...pto("2026-11-23"), label: "TIME_OFF" }, { ...pto("2026-11-23"), nameOnSheet: "Ghost" }] as never, users, [], [], "2026-11-24", range)).toEqual([]);
  });
});
