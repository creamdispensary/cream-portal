import { describe, expect, it } from "vitest";
import { summaryRows } from "@/lib/payrollSummary";

const emp = (name: string, workedMin: number, otMin: number, sickHours: number, ptoHours: number, payType = "HOURLY") =>
  ({ name, jobTitle: "BudTend.", payType, pay: { workedMin, otMin, sickHours, ptoHours } });

describe("payroll summary", () => {
  it("splits regular and overtime and adds PTO and sick into total paid hours", () => {
    const { rows } = summaryRows([emp("Ana", 45 * 60, 5 * 60, 8, 4)]);
    expect(rows[0]).toMatchObject({ regular: 40, overtime: 5, worked: 45, pto: 4, sick: 8, total: 57 });
  });
  it("rounds minutes to two decimals", () => {
    expect(summaryRows([emp("Ben", 8 * 60 + 20, 0, 0, 0)]).rows[0].worked).toBe(8.33);
  });
  it("totals every column", () => {
    const { totals } = summaryRows([emp("Ana", 600, 0, 8, 0), emp("Ben", 1200, 60, 0, 8)]);
    expect(totals).toMatchObject({ worked: 30, overtime: 1, regular: 29, pto: 8, sick: 8, total: 46 });
  });
  it("counts no shows per employee and labels salary", () => {
    const { rows, totals } = summaryRows([emp("Ana", 0, 0, 0, 0, "SALARY"), emp("Ben", 480, 0, 0, 0)], new Map([["Ben", 2]]));
    expect(rows.map((r) => [r.payType, r.noShows])).toEqual([["Salary", 0], ["Hourly", 2]]);
    expect(totals.noShows).toBe(2);
  });
  it("an empty period still gives a total row of zeros", () => {
    expect(summaryRows([]).totals.total).toBe(0);
  });
});
