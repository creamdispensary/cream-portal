import { describe, expect, it, vi } from "vitest";

const u = { id: "u1", name: "Aja", email: "a@x.com", phone: "2015550123", jobTitle: "BudTend.", role: "EMPLOYEE", employmentType: "FULL_TIME", active: true, addrLine1: "1 Main", addrLine2: "", addrCity: "Hoboken", addrState: "NJ", addrZip: "07030" };
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findMany: async () => [u] },
    timeEntry: { findMany: async () => [{ clockIn: new Date("2026-11-09T13:30:00Z"), clockOut: new Date("2026-11-09T22:00:00Z"), note: "", editedAt: null, user: u }] },
    timeOffRequest: { findMany: async () => [{ user: u, status: "APPROVED", submittedAt: new Date(), days: [{ date: "2026-11-20", shift: "FULL", usePto: true }], reason: "x", decidedByName: "H", decidedAt: new Date(), managerComments: "", cancelStatus: "" }] },
    sickLog: { findMany: async () => [{ user: u, date: "2026-11-10", kind: "SICK", hours: 8, slot: "", note: "", markedById: "u1", createdAt: new Date() }] },
    scheduleShift: { findMany: async () => [{ date: "2026-11-09", nameOnSheet: "Aja", jobTitle: "BudTend.", slot: "OPEN", startMin: 510, endMin: 1020, label: "", col: 0 }] },
    scheduleUpload: { findMany: async () => [{ createdAt: new Date(), weekStart: "2026-11-09", filename: "x.pdf", uploadedById: "u1" }] },
    scheduleChange: { findMany: async () => [{ createdAt: new Date(), weekStart: "2026-11-09", date: "2026-11-09", employee: "Aja", summary: "Open: shift 9am to 5pm", savedBy: "H" }] },
  },
}));
vi.mock("@/lib/settings", async () => { const p = await import("@/lib/payroll"); return { getPayrollSettings: async () => p.DEFAULT_PAYROLL_SETTINGS }; });
vi.mock("@/lib/reports", async () => {
  const { employerTaxes, DEFAULT_PAYROLL_SETTINGS: S } = await import("@/lib/payroll");
  return { buildReport: async () => ({ rows: [{ name: "Aja", jobTitle: "BudTend.", payType: "HOURLY", payRateCents: 2000, pay: { workedMin: 480, otMin: 0, sickHours: 8, ptoHours: 0, grossCents: 32000 }, taxes: employerTaxes(32000, 0, S, true), laborCents: 40000, zip: "07030", jc: "nonresident" }], totals: { workedMin: 480, otMin: 0, sickHours: 8, ptoHours: 0, grossCents: 32000, taxCents: 5000, laborCents: 40000, jcCents: 320 } }) };
});

describe("workbook", () => {
  it("has every sheet with data", async () => {
    const { buildWorkbook } = await import("@/lib/excel");
    const wb = await buildWorkbook(new Date("2026-11-22T15:00:00Z"));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Payroll Summary", "About", "By Pay Period", "By Month", "Clock-ins", "Time Off", "PTO & Sick", "Schedule", "Schedule Changes", "Hours & Labor", "Employees"]);
    expect(wb.getWorksheet("Clock-ins")!.getRow(2).getCell(7).value).toBe(8.5);
    expect(wb.getWorksheet("Clock-ins")!.getRow(2).getCell(3).value).toBe("2026-11-02 to 2026-11-15");
    expect(wb.getWorksheet("Clock-ins")!.getRow(2).getCell(4).value).toBe("November 2026");
    const ps = wb.getWorksheet("Payroll Summary")!;
    expect(String(ps.getRow(1).getCell(1).value)).toContain("payroll summary");
    expect(ps.getRow(4).values).toContain("Total paid hours");
    expect(ps.getRow(5).getCell(1).value).toBe("Aja");
    expect([5, 6, 7, 8, 9].map((c) => ps.getRow(5).getCell(c).value)).toEqual([0, 8, 0, 8, 16]); // overtime, worked, PTO, sick, total paid
    expect(ps.getRow(6).getCell(1).value).toBe("TOTAL");
    expect(ps.getRow(6).getCell(9).value).toBe(16);
    const bm = wb.getWorksheet("By Month")!;
    expect(bm.getRow(2).getCell(1).value).toBe("November 2026");
    expect(bm.getRow(2).getCell(3).value).toBe(8.5);
    expect(bm.getRow(3).getCell(2).value).toBe("TOTAL");
    const bp = wb.getWorksheet("By Pay Period")!;
    expect(bp.getRow(2).getCell(1).value).toMatch(/ to /);
    expect(bp.getRow(2).getCell(8).value).toBe(320);
    expect(wb.getWorksheet("Schedule Changes")!.rowCount).toBe(3);
    expect(wb.getWorksheet("Hours & Labor")!.getRow(2).getCell(19).value).toBe(3.2);
    const buf = await wb.xlsx.writeBuffer();
    expect((buf as ArrayBuffer).byteLength).toBeGreaterThan(2000);
  });
});
