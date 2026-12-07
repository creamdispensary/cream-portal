import { describe, expect, it } from "vitest";
import { planReconcile, withoutEntry, type JournalLine } from "@/lib/journal";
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

describe("deleting a time entry from the journal", () => {
  const L = (o: object) => JSON.stringify(o);
  const lines = [
    L({ opId: "a", event: "CLOCK_IN", status: "intent", userId: "u1" }),
    L({ opId: "a", event: "CLOCK_IN", status: "ok", userId: "u1", entryId: "E1" }),
    L({ opId: "b", event: "CLOCK_OUT", status: "intent", userId: "u1" }),
    L({ opId: "b", event: "CLOCK_OUT", status: "ok", userId: "u1", entryId: "E1" }),
    L({ opId: "c", event: "TIME_CARD", status: "intent", data: { id: "E1" } }),
    L({ opId: "d", event: "CLOCK_IN", status: "ok", userId: "u2", entryId: "E2" }),
    "not json",
  ];
  it("drops every record of that entry (intent and ok lines) and nothing else", () => {
    const r = withoutEntry(lines, "E1");
    expect(r.removed).toBe(5);
    expect(r.keep).toEqual([lines[5], "not json"]);
  });
  it("does nothing for an entry that is not there", () => expect(withoutEntry(lines, "zzz")).toEqual({ keep: lines, removed: 0 }));
});

import { canSeeEvent, parseEventInput, splitVisible } from "@/lib/events";
describe("events limited to certain employees", () => {
  const mgr = { id: "m", manager: true }, kareem = { id: "k", manager: false }, john = { id: "j", manager: false };
  it("everyone sees an event with no limit, even signed-out visitors", () => {
    expect(canSeeEvent("", null)).toBe(true);
    expect(canSeeEvent(undefined, john)).toBe(true);
  });
  it("a limited event is for managers and the chosen employees only", () => {
    expect(canSeeEvent("k,x", mgr)).toBe(true);
    expect(canSeeEvent("k,x", kareem)).toBe(true);
    expect(canSeeEvent("k,x", john)).toBe(false);
    expect(canSeeEvent("k,x", null)).toBe(false);
  });
  it("parses the list from the form, de-duplicated", () => {
    const p = parseEventInput({ title: "Training", date: "2026-12-10", allDay: true, visibleTo: ["k", "j", "k"] });
    expect(p.ok && p.data.visibleTo).toBe("k,j");
    expect(splitVisible("k,j")).toEqual(["k", "j"]);
    const none = parseEventInput({ title: "Training", date: "2026-12-10", allDay: true });
    expect(none.ok && none.data.visibleTo).toBeUndefined();
    const clear = parseEventInput({ title: "Training", date: "2026-12-10", allDay: true, visibleTo: [] });
    expect(clear.ok && clear.data.visibleTo).toBe("");
  });
});
