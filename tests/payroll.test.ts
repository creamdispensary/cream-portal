import { describe, expect, it } from "vitest";
import { computeEmployeePay, DEFAULT_PAYROLL_SETTINGS as S, employerTaxes } from "@/lib/payroll";
import { nyLocalToUtc } from "@/lib/time";

const shift = (date: string, inH: number, outH: number) => ({
  clockIn: nyLocalToUtc(date, Math.floor(inH), (inH % 1) * 60),
  clockOut: nyLocalToUtc(date, Math.floor(outH), (outH % 1) * 60),
});
const hourly = { payType: "HOURLY", payRateCents: 2000 };
const range = { start: "2026-11-16", end: "2026-11-29" };

describe("hours and pay", () => {
  it("sums hours and pays straight time under 40/week", () => {
    const e = [shift("2026-11-16", 9, 17), shift("2026-11-17", 9, 17.5)];
    const p = computeEmployeePay(hourly, e, [], range, S);
    expect(p.workedMin).toBe(8 * 60 + 8.5 * 60);
    expect(p.otMin).toBe(0);
    expect(p.grossCents).toBe(Math.round(16.5 * 2000));
  });
  it("pays 1.5x after 40 hours in a Mon-Sun week", () => {
    const e = ["16", "17", "18", "19", "20", "21"].map((d) => shift(`2026-11-${d}`, 9, 18)); // 6 x 9h = 54h
    const p = computeEmployeePay(hourly, e, [], range, S);
    expect(p.regularMin).toBe(40 * 60);
    expect(p.otMin).toBe(14 * 60);
    expect(p.grossCents).toBe(40 * 2000 + Math.round(14 * 2000 * 1.5));
  });
  it("does not carry overtime across weeks", () => {
    const wk1 = ["16", "17", "18"].map((d) => shift(`2026-11-${d}`, 9, 19)); // 30h
    const wk2 = ["23", "24", "25"].map((d) => shift(`2026-11-${d}`, 9, 19)); // 30h
    expect(computeEmployeePay(hourly, [...wk1, ...wk2], [], range, S).otMin).toBe(0);
  });
  it("custom range cutting a week still judges OT on the whole week", () => {
    const e = ["16", "17", "18", "19", "20"].map((d) => shift(`2026-11-${d}`, 9, 18)); // 45h Mon-Fri
    const p = computeEmployeePay(hourly, e, [], { start: "2026-11-19", end: "2026-11-20" }, S);
    expect(p.workedMin).toBe(18 * 60);
    expect(p.otMin).toBe(5 * 60); // the OT lands on Thu/Fri
  });
  it("salaried staff: annual/26 per pay period regardless of hours", () => {
    const p = computeEmployeePay({ payType: "SALARY", payRateCents: 5_200_000 }, [shift("2026-11-16", 9, 17)], [], range, S);
    expect(p.grossCents).toBe(200_000);
  });
  it("paid sick hours add to gross", () => {
    const p = computeEmployeePay(hourly, [], [{ date: "2026-11-18", hours: 8 }], range, S);
    expect(p.grossCents).toBe(8 * 2000);
  });
  it("an open shift counts up to now", () => {
    const now = nyLocalToUtc("2026-11-16", 13, 0);
    const p = computeEmployeePay(hourly, [{ clockIn: nyLocalToUtc("2026-11-16", 9, 0), clockOut: null }], [], range, S, now);
    expect(p.workedMin).toBe(240);
  });
});

describe("employer taxes", () => {
  it("first paycheck of the year pays everything", () => {
    const t = employerTaxes(100_000, 0, S); // $1,000
    expect(t.socialSecurity).toBe(6200);
    expect(t.medicare).toBe(1450);
    expect(t.futa).toBe(600);
    expect(t.njSui).toBe(2800);
    expect(t.njTdi).toBe(500);
    expect(t.total).toBe(6200 + 1450 + 600 + 2800 + 500);
  });
  it("FUTA stops after $7,000 and NJ UI after $44,800", () => {
    const t = employerTaxes(100_000, 700_000, S); // already at $7,000 YTD
    expect(t.futa).toBe(0);
    expect(t.njSui).toBe(2800);
    const t2 = employerTaxes(100_000, 4_480_000, S);
    expect(t2.njSui).toBe(0);
    expect(t2.njTdi).toBe(0);
    expect(t2.socialSecurity).toBe(6200);
  });
  it("only the portion under the wage base is taxed in the crossing period", () => {
    const t = employerTaxes(100_000, 650_000, S); // $6,500 YTD + $1,000 -> $500 under FUTA base
    expect(t.futa).toBe(300);
  });
});
