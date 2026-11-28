import { describe, expect, it } from "vitest";
import { hmToMin, planCellOp, shiftHours, type RowLite } from "../lib/cellops";

const work = (id: string, slot: string): RowLite => ({ id, slot, label: "", startMin: 510, endMin: 840 });
const mark = (id: string, slot: string, label: string): RowLite => ({ id, slot, label, startMin: null, endMin: null });

describe("planCellOp", () => {
  it("replaces the shift in a slot and keeps the other slots", () => {
    const p = planCellOp([work("a", "OPEN"), work("b", "CLOSE")], { op: "shift", slot: "OPEN", start: 540, end: 960 });
    expect(p.deleteIds).toEqual(["a"]);
    expect(p.create).toEqual([{ slot: "OPEN", startMin: 540, endMin: 960, label: "" }]);
  });
  it("adding a shift to a gray day lifts the gray block", () => {
    const p = planCellOp([mark("g", "OPEN", "UNAVAILABLE")], { op: "shift", slot: "CLOSE", start: 1020, end: 1395 });
    expect(p.deleteIds).toEqual(["g"]);
    expect(p.create[0]).toMatchObject({ slot: "CLOSE", startMin: 1020, endMin: 1395 });
  });
  it("an overnight end time rolls past midnight", () => {
    const p = planCellOp([], { op: "shift", slot: "CLOSE", start: 1020, end: 60 });
    expect(p.create[0].endMin).toBe(1500);
  });
  it("marks a slot as time off or PTO, replacing a shift there", () => {
    expect(planCellOp([work("a", "OPEN")], { op: "off", slot: "OPEN" })).toEqual({ deleteIds: ["a"], create: [{ slot: "OPEN", startMin: null, endMin: null, label: "TIME_OFF" }] });
    expect(planCellOp([mark("m", "CLOSE", "TIME_OFF")], { op: "pto", slot: "CLOSE" }).create[0].label).toBe("PTO");
  });
  it("clear removes the slot's shift or marker", () => {
    expect(planCellOp([work("a", "OPEN"), mark("m", "CLOSE", "PTO")], { op: "clear", slot: "CLOSE" })).toEqual({ deleteIds: ["m"], create: [] });
  });
  it("a whole day off replaces everything with one gray block", () => {
    const p = planCellOp([work("a", "OPEN"), work("b", "CLOSE")], { op: "rest" });
    expect(p.deleteIds.sort()).toEqual(["a", "b"]);
    expect(p.create).toEqual([{ slot: "OPEN", startMin: null, endMin: null, label: "UNAVAILABLE" }]);
  });
  it("rejects bad input", () => {
    expect(() => planCellOp([], { op: "shift", slot: "LUNCH", start: 1, end: 2 })).toThrow();
    expect(() => planCellOp([], { op: "shift", slot: "OPEN", start: 600, end: 600 })).toThrow();
    expect(() => planCellOp([], { op: "note", slot: "OPEN", label: " " })).toThrow();
    expect(() => planCellOp([], { op: "note", slot: "OPEN", label: "PTO" })).toThrow();
  });
});

describe("shift hours and times", () => {
  it("computes shift length", () => {
    expect(shiftHours(510, 840)).toBe(5.5);
    expect(shiftHours(1020, 1395)).toBe(6.25);
    expect(shiftHours(null, null)).toBeNull();
  });
  it("parses HH:MM", () => {
    expect(hmToMin("08:30")).toBe(510);
    expect(hmToMin("")).toBeNull();
  });
});
