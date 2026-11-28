import { describe, expect, it } from "vitest";
import { addDays, dayBoundsUtc, mondayOf, nyLocalToUtc, payPeriodFor, shiftPayPeriod, toNYDate, weekdayOf } from "@/lib/time";

describe("pay periods", () => {
  it("matches the known cadence: Nov 2-15, Nov 16-29, Nov 30-Dec 13", () => {
    expect(payPeriodFor("2026-11-02")).toEqual({ start: "2026-11-02", end: "2026-11-15" });
    expect(payPeriodFor("2026-11-15")).toEqual({ start: "2026-11-02", end: "2026-11-15" });
    expect(payPeriodFor("2026-11-21")).toEqual({ start: "2026-11-16", end: "2026-11-29" });
    expect(payPeriodFor("2026-11-30")).toEqual({ start: "2026-11-30", end: "2026-12-13" });
    expect(shiftPayPeriod(payPeriodFor("2026-11-21"), 1)).toEqual({ start: "2026-11-30", end: "2026-12-13" });
  });
  it("works before the anchor and across years", () => {
    expect(payPeriodFor("2026-10-31")).toEqual({ start: "2026-10-19", end: "2026-11-01" });
    expect(payPeriodFor("2027-01-05")).toEqual({ start: "2026-12-28", end: "2027-01-10" });
  });
  it("periods always start on a Monday", () => {
    for (let i = 0; i < 60; i++) expect(weekdayOf(payPeriodFor(addDays("2026-01-01", i * 9)).start)).toBe(1);
  });
});

describe("timezone helpers", () => {
  it("handles EST and EDT", () => {
    expect(nyLocalToUtc("2026-11-21", 9, 0).toISOString()).toBe("2026-11-21T14:00:00.000Z");
    expect(nyLocalToUtc("2026-07-01", 9, 0).toISOString()).toBe("2026-07-01T13:00:00.000Z");
  });
  it("assigns late-night shifts to the New York day", () => {
    expect(toNYDate(new Date("2026-11-22T03:30:00Z"))).toBe("2026-11-21"); // 10:30pm Sat
  });
  it("day bounds are DST-safe (fall back day is 25h)", () => {
    const [a, b] = dayBoundsUtc("2026-11-01");
    expect((b.getTime() - a.getTime()) / 3600000).toBe(25);
  });
  it("mondayOf", () => {
    expect(mondayOf("2026-11-21")).toBe("2026-11-16");
    expect(mondayOf("2026-11-22")).toBe("2026-11-16");
    expect(mondayOf("2026-11-16")).toBe("2026-11-16");
  });
});

import { fmtClock, fmtHms } from "../lib/time";
describe("time card labels", () => {
  it("formats H:MM:SS", () => {
    expect(fmtHms(25284)).toBe("7:01:24");
    expect(fmtHms(0)).toBe("0:00:00");
    expect(fmtHms(3599.6)).toBe("1:00:00");
  });
  it("formats clock times in New York", () => {
    expect(fmtClock(new Date("2026-11-21T13:30:00Z"))).toBe("11/21/2026 - 8:30 am");
    expect(fmtClock(new Date("2026-11-21T20:31:00Z"))).toBe("11/21/2026 - 3:31 pm");
    expect(fmtClock(new Date("2026-11-22T05:05:00Z"))).toBe("11/22/2026 - 12:05 am");
  });
});
