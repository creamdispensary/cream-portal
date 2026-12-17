import { describe, expect, it } from "vitest";
import { identityFor, isTimedWork, OPEN_SWAP, sameShift, shiftKey, swapIssues, swapProblems, type SwapRow } from "../lib/swapCore";

const row = (userId: string, date: string, slot: string, s: number | null, e: number | null, label = ""): SwapRow => ({ userId, date, slot, startMin: s, endMin: e, label, nameOnSheet: userId, jobTitle: "Budtender", col: 1 });
const mine = row("ana", "2026-12-10", "OPEN", 540, 960);
const theirs = row("ben", "2026-12-12", "CLOSE", 840, 1380);
const base = { requesterId: "ana", partnerId: "ben", mine, theirs, others: [mine, theirs], marked: false, blocked: [], today: "2026-12-05" };

describe("swapProblems", () => {
  it("allows a clean trade", () => expect(swapProblems(base)).toEqual([]));
  it("blocks swapping with yourself", () => expect(swapProblems({ ...base, partnerId: "ana" }).length).toBeGreaterThan(0));
  it("blocks notes and day-off markers", () => {
    expect(isTimedWork(row("a", "2026-12-10", "OPEN", null, null, "Break Coverage"))).toBe(false);
    expect(isTimedWork(row("a", "2026-12-10", "OPEN", 540, 960, "PTO"))).toBe(false);
    expect(swapProblems({ ...base, theirs: row("ben", "2026-12-12", "CLOSE", null, null, "Break Coverage") }).length).toBeGreaterThan(0);
  });
  it("only allows swaps within the same Monday-to-Sunday week", () => {
    const next = row("ben", "2026-12-14", "CLOSE", 840, 1380); // the following Monday
    expect(swapProblems({ ...base, theirs: next, others: [mine, next] }).join(" ")).toMatch(/same week/);
    const sun = row("ben", "2026-12-13", "CLOSE", 840, 1380); // Sunday of mine's week (Dec 10 is Thursday)
    expect(swapProblems({ ...base, theirs: sun, others: [mine, sun] })).toEqual([]);
  });
  it("blocks past days", () => expect(swapProblems({ ...base, today: "2026-12-11" }).join(" ")).toMatch(/already started/));
  it("blocks marked shifts", () => expect(swapProblems({ ...base, marked: true }).join(" ")).toMatch(/marked/));
  it("blocks a double booking for the person receiving the shift", () => {
    const clash = row("ana", "2026-12-12", "SHIFT2", 900, 1200);
    expect(swapProblems({ ...base, others: [mine, theirs, clash] }).join(" ")).toMatch(/double-booked/);
  });
  it("lets a same-day trade through (the shift given away does not clash)", () => {
    const m = row("ana", "2026-12-12", "OPEN", 540, 960), t = row("ben", "2026-12-12", "CLOSE", 840, 1380);
    expect(swapProblems({ ...base, mine: m, theirs: t, others: [m, t] })).toEqual([]);
  });
  it("time off is a warning for the managers, not a block", () => {
    const r = swapIssues({ ...base, blocked: [{ userId: "ben", date: "2026-12-10", slot: "OPEN" }], partnerName: "Ben" });
    expect(r.problems).toEqual([]);
    expect(r.warnings.join(" ")).toMatch(/Ben is scheduled off for the opening shift on .*, but they would take the opening shift/);
  });
  it("names which shifts you are off, or that you are off all day, with correct grammar", () => {
    const warn = (slots: string[], name?: string) => swapIssues({ ...base, requesterName: name, theirs: row("ben", "2026-12-12", "OPEN", 540, 900), others: [mine, row("ben", "2026-12-12", "OPEN", 540, 900), ...slots.map((s) => row("ana", "2026-12-12", s, null, null, "TIME_OFF"))] }).warnings.join(" ");
    expect(warn(["OPEN", "SHIFT2"])).toMatch(/^You are scheduled off for the opening and mid-day shifts on .*, but you would take the opening shift\.$/);
    expect(warn(["OPEN", "SHIFT2", "CLOSE"])).toMatch(/^You are scheduled off all day on /);
    expect(warn(["OPEN"], "John W.")).toMatch(/^John W\. is scheduled off for the opening shift/);
    expect(warn(["OPEN", "SHIFT2"])).not.toMatch(/You is|You has/);
    expect(swapProblems({ ...base, others: [mine, theirs, row("ana", "2026-12-12", "CLOSE", null, null, "TIME_OFF")] })).toEqual([]);
  });
  it("does not block a gray regular day off", () => {
    const t = row("ben", "2026-12-12", "OPEN", 540, 900);
    expect(swapProblems({ ...base, theirs: t, others: [mine, t, row("ana", "2026-12-12", "OPEN", null, null, "UNAVAILABLE")] })).toEqual([]);
  });
});

describe("helpers", () => {
  it("matches shifts by owner, day, slot and times", () => {
    expect(sameShift(mine, { ...mine, id: "x" })).toBe(true);
    expect(sameShift(mine, theirs)).toBe(false);
    expect(shiftKey("ana", "2026-12-10", "OPEN", 540, 960)).toBe("ana|2026-12-10|OPEN|540|960");
  });
  it("uses the person's own column on the sheet when the shift moves", () => {
    const week = [{ ...row("ben", "2026-12-08", "OPEN", 540, 960), nameOnSheet: "Ben R", jobTitle: "Lead", col: 4 }];
    expect(identityFor(week, "ben", { name: "Ben Ross", scheduleName: null, jobTitle: "" })).toEqual({ nameOnSheet: "Ben R", jobTitle: "Lead", col: 4 });
    expect(identityFor([], "ben", { name: "Ben Ross", scheduleName: "Ben R.", jobTitle: "Budtender" })).toEqual({ nameOnSheet: "Ben R.", jobTitle: "Budtender", col: 1000 });
  });
  it("treats both pending states as open", () => expect(OPEN_SWAP).toEqual(["PENDING_PARTNER", "PENDING_MANAGER"]));
});

describe("pick-up (take a shift, give nothing back)", () => {
  const theirs = row("ben", "2026-12-21", "CLOSE", 840, 1320);
  it("allows taking a shift on an empty day", () => {
    expect(swapIssues({ requesterId: "ana", partnerId: "ben", mine: null, theirs, others: [theirs], marked: false, blocked: [], today: "2026-12-16" }).problems).toEqual([]);
  });
  it("blocks a double-booking for the person taking it, and past days", () => {
    const clash = row("ana", "2026-12-21", "OPEN", 540, 900);
    expect(swapIssues({ requesterId: "ana", partnerId: "ben", mine: null, theirs, others: [theirs, clash], marked: false, blocked: [], today: "2026-12-16" }).problems.length).toBeGreaterThan(0);
    expect(swapIssues({ requesterId: "ana", partnerId: "ben", mine: null, theirs, others: [theirs], marked: false, blocked: [], today: "2026-12-30" }).problems.length).toBeGreaterThan(0);
  });
});
