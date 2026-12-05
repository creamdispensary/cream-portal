/** The "Payroll Summary" sheet: one clean line per employee for one pay period (pure, so it can be unit tested). */
export type SummaryInput = {
  name: string;
  jobTitle: string;
  payType: string;
  pay: { workedMin: number; otMin: number; regularMin?: number; sickHours: number; ptoHours: number };
};
export type SummaryRow = {
  name: string; jobTitle: string; payType: string;
  regular: number; overtime: number; worked: number; pto: number; sick: number; total: number; noShows: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Hours worked = regular + overtime (clock time). Paid hours = hours worked + PTO + sick.
 * `noShows` maps an employee name to how many no-show marks they have in the period.
 */
export function summaryRows(rows: SummaryInput[], noShows: Map<string, number> = new Map()): { rows: SummaryRow[]; totals: Omit<SummaryRow, "name" | "jobTitle" | "payType"> } {
  const out = rows.map((x): SummaryRow => {
    const worked = r2(x.pay.workedMin / 60);
    const overtime = r2(x.pay.otMin / 60);
    const regular = r2(worked - overtime);
    const pto = r2(x.pay.ptoHours);
    const sick = r2(x.pay.sickHours);
    return { name: x.name, jobTitle: x.jobTitle, payType: x.payType === "SALARY" ? "Salary" : "Hourly", regular, overtime, worked, pto, sick, total: r2(worked + pto + sick), noShows: noShows.get(x.name) ?? 0 };
  });
  const sum = (f: (r: SummaryRow) => number) => r2(out.reduce((a, r) => a + f(r), 0));
  return { rows: out, totals: { regular: sum((r) => r.regular), overtime: sum((r) => r.overtime), worked: sum((r) => r.worked), pto: sum((r) => r.pto), sick: sum((r) => r.sick), total: sum((r) => r.total), noShows: sum((r) => r.noShows) } };
}
