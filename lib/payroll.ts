import { addDays, daysBetween, mondayOf, toNYDate, type DateRange } from "./time";

export type PayrollSettings = {
  overtimeEnabled: boolean; // FLSA/NJ: 1.5x over 40 hrs in a Mon-Sun workweek (hourly staff)
  otMultiplier: number;
  sickPaid: boolean; // NJ Earned Sick Leave is paid leave
  ssRate: number; // employer Social Security
  ssWageBase: number; // dollars
  medicareRate: number;
  futaRate: number; // 0.6% after the standard 5.4% state credit
  futaWageBase: number;
  njSuiRate: number; // NJ UI + Workforce Dev/Supplemental Workforce (new employer: 2.6825% + 0.1175%)
  njSuiWageBase: number;
  njTdiRate: number; // NJ employer disability (0.1%-0.75% by experience; new employer 0.5%)
  njTdiWageBase: number;
  workersCompRate: number; // optional: your policy's effective % of payroll
  otherRate: number; // optional catch-all employer cost
  jcPayrollRate: number; // Jersey City payroll tax: 1% of gross, employer-paid, non-Jersey City residents only
  jcZips: string; // comma/space separated zip codes that count as Jersey City residents
};

/** USPS Jersey City zips plus 07312 (listed by the city's tax office). */
export const DEFAULT_JC_ZIPS = "07097, 07302, 07303, 07304, 07305, 07306, 07307, 07308, 07310, 07311, 07312, 07395, 07399";

// 2026 figures. Sources: IRS/SSA (FICA, FUTA), NJDOL 2026 rate notice. These are ESTIMATES:
// replace NJ rates with the ones on your NJDOL rate notice.
export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = {
  overtimeEnabled: true,
  otMultiplier: 1.5,
  sickPaid: true,
  ssRate: 0.062,
  ssWageBase: 184500,
  medicareRate: 0.0145,
  futaRate: 0.006,
  futaWageBase: 7000,
  njSuiRate: 0.028,
  njSuiWageBase: 44800,
  njTdiRate: 0.005,
  njTdiWageBase: 44800,
  workersCompRate: 0,
  otherRate: 0,
  jcPayrollRate: 0.01,
  jcZips: DEFAULT_JC_ZIPS,
};

export type EntryLike = { clockIn: Date; clockOut: Date | null };

export function entryMinutes(e: EntryLike, now: Date): number {
  const end = e.clockOut ?? now;
  return Math.max(0, (end.getTime() - e.clockIn.getTime()) / 60000);
}

export type PayUser = { payType: string; payRateCents: number };
export type SickLike = { date: string; hours: number; kind?: string }; // kind: SICK (default) | PTO | NO_SHOW | REQUESTED_OFF

export type EmployeePay = {
  workedMin: number;
  regularMin: number;
  otMin: number;
  sickHours: number;
  ptoHours: number;
  grossCents: number;
};

/**
 * Compute pay for [range]. `entries` may include shifts outside the range (the surrounding
 * Mon-Sun weeks) so weekly overtime is judged on the whole workweek; only shifts whose clock-in
 * date falls inside the range are paid.
 */
export function computeEmployeePay(
  user: PayUser,
  entries: EntryLike[],
  sick: SickLike[],
  range: DateRange,
  s: PayrollSettings,
  now = new Date(),
): EmployeePay {
  const sorted = [...entries].sort((a, b) => a.clockIn.getTime() - b.clockIn.getTime());
  const weekTotals = new Map<string, number>();
  let workedMin = 0;
  let regularMin = 0;
  let otMin = 0;

  for (const e of sorted) {
    const day = toNYDate(e.clockIn);
    const wk = mondayOf(day);
    const mins = entryMinutes(e, now);
    const before = weekTotals.get(wk) ?? 0;
    const regCap = s.overtimeEnabled && user.payType === "HOURLY" ? Math.max(0, 2400 - before) : mins;
    const reg = Math.min(mins, regCap);
    const ot = mins - reg;
    weekTotals.set(wk, before + mins);
    if (day >= range.start && day <= range.end) {
      workedMin += mins;
      regularMin += reg;
      otMin += ot;
    }
  }

  const inRange = sick.filter((x) => x.date >= range.start && x.date <= range.end);
  const sickHours = inRange.filter((x) => (x.kind ?? "SICK") === "SICK").reduce((a, x) => a + x.hours, 0);
  const ptoHours = inRange.filter((x) => x.kind === "PTO").reduce((a, x) => a + x.hours, 0); // PTO is always paid

  let grossCents = 0;
  if (user.payType === "SALARY") {
    const days = daysBetween(range.start, range.end) + 1;
    grossCents = Math.round((user.payRateCents / 26) * (days / 14));
  } else {
    const rate = user.payRateCents;
    grossCents = Math.round(
      (regularMin / 60) * rate + (otMin / 60) * rate * s.otMultiplier + ((s.sickPaid ? sickHours : 0) + ptoHours) * rate,
    );
  }
  return { workedMin, regularMin, otMin, sickHours, ptoHours, grossCents };
}

export type EmployerTaxes = {
  socialSecurity: number;
  medicare: number;
  futa: number;
  njSui: number;
  njTdi: number;
  workersComp: number;
  other: number;
  jcPayroll: number;
  total: number;
};

const taxable = (gross: number, ytdBefore: number, baseCents: number) =>
  Math.max(0, Math.min(ytdBefore + gross, baseCents) - Math.min(ytdBefore, baseCents));

/** Employer-side payroll taxes in cents, honoring annual wage bases via year-to-date wages. */
export function employerTaxes(grossCents: number, ytdBeforeCents: number, s: PayrollSettings, jcApplies = false): EmployerTaxes {
  const t = (rate: number, baseDollars: number) =>
    Math.round(taxable(grossCents, ytdBeforeCents, baseDollars * 100) * rate);
  const socialSecurity = t(s.ssRate, s.ssWageBase);
  const medicare = Math.round(grossCents * s.medicareRate);
  const futa = t(s.futaRate, s.futaWageBase);
  const njSui = t(s.njSuiRate, s.njSuiWageBase);
  const njTdi = t(s.njTdiRate, s.njTdiWageBase);
  const workersComp = Math.round(grossCents * s.workersCompRate);
  const other = Math.round(grossCents * s.otherRate);
  const jcPayroll = jcApplies ? Math.round(grossCents * s.jcPayrollRate) : 0;
  return {
    socialSecurity,
    medicare,
    futa,
    njSui,
    njTdi,
    workersComp,
    other,
    jcPayroll,
    total: socialSecurity + medicare + futa + njSui + njTdi + workersComp + other + jcPayroll,
  };
}

export const money = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Week bounds (Mon..Sun) padding so overtime is computed on whole workweeks. */
export function paddedRange(range: DateRange): DateRange {
  return { start: mondayOf(range.start), end: addDays(mondayOf(range.end), 6) };
}
