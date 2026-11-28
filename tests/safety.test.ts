import { describe, expect, it } from "vitest";
import { planReconcile, type JournalLine } from "@/lib/journal";
import { backupName, pruneList } from "@/lib/backupPlan";
import { shouldSend } from "@/lib/throttle";

const L = (o: Partial<JournalLine>): JournalLine => ({ ts: "t", opId: "a", event: "CLOCK_IN", status: "intent", userId: "u1", at: "2026-11-23T14:00:00.000Z", ...o });
const e = (o: object) => ({ id: "x", userId: "u1", clockIn: new Date("2026-11-23T14:00:00Z"), clockOut: null, ...o });

describe("journal reconcile", () => {
  it("flags a punch that was attempted but never saved", () => {
    expect(planReconcile([L({}), L({ status: "failed" })], [])).toEqual([{ opId: "a", kind: "CLOCK_IN", userId: "u1", at: "2026-11-23T14:00:00.000Z" }]);
  });
  it("ignores punches confirmed ok, or already present in the database", () => {
    expect(planReconcile([L({}), L({ status: "ok" })], [])).toEqual([]);
    expect(planReconcile([L({})], [e({})])).toEqual([]);
  });
  it("checks clock-outs against the saved clock-out time", () => {
    const out = L({ event: "CLOCK_OUT", at: "2026-11-23T22:00:00.000Z" });
    expect(planReconcile([out], [e({})])).toHaveLength(1);
    expect(planReconcile([out], [e({ clockOut: new Date("2026-11-23T22:00:00Z") })])).toEqual([]);
  });
});

describe("backup pruning", () => {
  const names = Array.from({ length: 100 }, (_, i) => backupName(new Date(Date.UTC(2026, 10, 1) + i * 3600_000)));
  it("keeps the newest hourly ones and one per day", () => {
    const drop = pruneList(names, 48, 30);
    expect(drop.length).toBeLessThan(names.length - 48 + 1);
    expect(drop).not.toContain(names[99]);
    expect(names.filter((n) => !drop.includes(n)).length).toBeGreaterThanOrEqual(48);
  });
  it("never touches unrelated files", () => expect(pruneList(["notes.txt"], 1, 1)).toEqual([]));
});

describe("alert throttle", () => {
  it("sends the first time, then waits", () => {
    expect(shouldSend(undefined, 1000, 60_000)).toBe(true);
    expect(shouldSend(1000, 30_000, 60_000)).toBe(false);
    expect(shouldSend(1000, 61_001, 60_000)).toBe(true);
  });
});
