import { describe, expect, it } from "vitest";
import {
  isOverstay, overstayAt, scheduledWindow, wrap,
} from "@/lib/shiftAlertsCore";
import { nyLocalToUtc } from "@/lib/time";

const D = "2026-12-02";
const at = (h: number, m = 0) => nyLocalToUtc(D, h, m);
const w = (s: number, e: number) => scheduledWindow([{ startMin: s * 60, endMin: e * 60 }])!;

describe("scheduled window", () => {
  it("single shift", () => expect(w(9, 17)).toEqual({ startMin: 540, endMin: 1020, minutes: 480 }));
  it("two shifts with a gap count only the scheduled time", () => {
    const x = scheduledWindow([{ startMin: 540, endMin: 780 }, { startMin: 900, endMin: 1200 }])!;
    expect(x.minutes).toBe(240 + 300);
    expect([x.startMin, x.endMin]).toEqual([540, 1200]);
  });
  it("overlapping rows are not double counted", () => {
    expect(scheduledWindow([{ startMin: 540, endMin: 900 }, { startMin: 780, endMin: 1020 }])!.minutes).toBe(480);
  });
  it("overnight shift runs past midnight", () => expect(scheduledWindow([{ startMin: 1200, endMin: 120 }])).toEqual({ startMin: 1200, endMin: 1560, minutes: 360 }));
  it("label-only rows give no window", () => expect(scheduledWindow([{ startMin: null, endMin: null }])).toBeNull());
});

describe("4-hour overstay", () => {
  const win = w(9, 17); // ends 5pm
  it("fires exactly 4 hours after the scheduled end", () => {
    expect(overstayAt(D, win).getTime()).toBe(at(21).getTime());
    expect(isOverstay({ clockIn: at(9), clockOut: null }, D, win, at(20, 59))).toBe(false);
    expect(isOverstay({ clockIn: at(9), clockOut: null }, D, win, at(21))).toBe(true);
  });
  it("never for someone who clocked out, or with no schedule", () => {
    expect(isOverstay({ clockIn: at(9), clockOut: at(17) }, D, win, at(23))).toBe(false);
    expect(isOverstay({ clockIn: at(9), clockOut: null }, D, null, at(23))).toBe(false);
  });
  it("overnight shift ends the next morning", () => {
    const night = scheduledWindow([{ startMin: 20 * 60, endMin: 2 * 60 }])!;
    expect(overstayAt(D, night).getTime()).toBe(nyLocalToUtc("2026-12-03", 6, 0).getTime());
  });
  it("is DST-safe (spring forward 2026-03-08)", () => {
    expect(overstayAt("2026-03-08", w(9, 17)).toISOString()).toBe(nyLocalToUtc("2026-03-08", 21, 0).toISOString());
  });
});

describe("wrap", () => {
  it("wraps long lines", () => expect(wrap("a ".repeat(100).trim(), 20).every((l) => l.length <= 20)).toBe(true));
});
