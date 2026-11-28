import { describe, expect, it } from "vitest";
import { planSimulation, type SimShift } from "@/lib/simulate";

const users = [{ id: "u1", name: "Tiff Smith", scheduleName: "Tiff" }, { id: "u2", name: "Nia", scheduleName: null }];
const sh = (o: Partial<SimShift>): SimShift => ({ id: "x", date: "2026-11-23", userId: null, nameOnSheet: "Tiff", slot: "OPEN", startMin: 540, endMin: 1020, label: "", ...o });

describe("simulation plan", () => {
  it("clocks in and out at the scheduled times (New York)", () => {
    const p = planSimulation([sh({})], users, [], "2026-11-23");
    expect(p.entries).toHaveLength(1);
    expect(p.entries[0].clockIn.toISOString()).toBe("2026-11-23T14:00:00.000Z");
    expect(p.entries[0].clockOut.toISOString()).toBe("2026-11-23T22:00:00.000Z");
  });
  it("handles shifts that end after midnight", () => {
    const p = planSimulation([sh({ startMin: 1080, endMin: 60 })], users, [], "2026-11-23");
    expect((p.entries[0].clockOut.getTime() - p.entries[0].clockIn.getTime()) / 3600000).toBe(7);
  });
  it("skips time off, PTO, no-time rows, marked shifts, other weeks, and reports unlinked names", () => {
    const p = planSimulation(
      [sh({ label: "TIME_OFF" }), sh({ label: "PTO" }), sh({ startMin: null, endMin: null }), sh({ date: "2026-11-24", slot: "CLOSE" }), sh({ date: "2026-12-01" }), sh({ nameOnSheet: "Ghost" })],
      users, [{ userId: "u1", date: "2026-11-24", slot: "CLOSE" }], "2026-11-23");
    expect(p.entries).toHaveLength(0);
    expect(p.skippedNames).toEqual(["Ghost"]);
  });
  it("uses a linked userId over name matching", () => {
    expect(planSimulation([sh({ userId: "u2", nameOnSheet: "whoever" })], users, [], "2026-11-23").entries[0].userId).toBe("u2");
  });
});

import { readFileSync } from "fs";
import path from "path";
import { parseSchedulePdf } from "@/lib/schedulePdf";
describe("simulation from the Nov 9 schedule", () => {
  it("clocks Kareem in 8:30am and out 5pm on Monday Nov 9", async () => {
    const [w] = await parseSchedulePdf(new Uint8Array(readFileSync(path.join(__dirname, "fixtures/CREAM_Schedule_wk3.pdf"))));
    const shifts = w.shifts.map((s, i) => ({ id: String(i), date: s.date, userId: null, nameOnSheet: s.name, slot: s.slot, startMin: s.startMin, endMin: s.endMin, label: s.label }));
    const us = ["Kareem", "Nia", "John W.", "Tiff", "Aja", "Loren", "John", "Heinrich"].map((n) => ({ id: n, name: n, scheduleName: n }));
    const p = planSimulation(shifts, us, [], w.weekStart);
    const k = p.entries.find((e) => e.userId === "Kareem" && e.clockIn.toISOString().startsWith("2026-11-09"))!;
    expect(k.clockIn.toISOString()).toBe("2026-11-09T13:30:00.000Z"); // 8:30 am EST
    expect(k.clockOut.toISOString()).toBe("2026-11-09T22:00:00.000Z"); // 5:00 pm EST
    expect(p.skippedNames).toEqual([]);
  });
});
