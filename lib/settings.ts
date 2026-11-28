import { prisma } from "./db";
import { DEFAULT_PAYROLL_SETTINGS, type PayrollSettings } from "./payroll";
import { PAY_PERIOD_ANCHOR } from "./time";

export async function getPayrollSettings(): Promise<PayrollSettings> {
  const row = await prisma.setting.findUnique({ where: { key: "payroll" } });
  if (!row) return DEFAULT_PAYROLL_SETTINGS;
  try {
    return { ...DEFAULT_PAYROLL_SETTINGS, ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_PAYROLL_SETTINGS;
  }
}

export async function savePayrollSettings(s: PayrollSettings) {
  await prisma.setting.upsert({
    where: { key: "payroll" },
    update: { value: JSON.stringify(s) },
    create: { key: "payroll", value: JSON.stringify(s) },
  });
}

export const payPeriodAnchor = () => PAY_PERIOD_ANCHOR;
