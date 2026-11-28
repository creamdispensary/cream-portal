import { addDays, payPeriodFor, type DateRange } from "./time";

/** Every pay period from the one containing `from` through the one containing `to` (oldest first, at most `cap`). */
export function payPeriodsBetween(from: string, to: string, cap = 120): DateRange[] {
  const out: DateRange[] = [];
  let p = payPeriodFor(from);
  while (p.start <= to && out.length < cap) {
    out.push(p);
    p = payPeriodFor(addDays(p.end, 1));
  }
  return out;
}

export const excelFileName = (d: string) => `cream-data-${d}.xlsx`;

/** Dated snapshots to delete, keeping the newest `keep`. */
export function pruneExcel(files: string[], keep = 90): string[] {
  const dated = files.filter((f) => /^cream-data-\d{4}-\d{2}-\d{2}\.xlsx$/.test(f)).sort();
  return dated.slice(0, Math.max(0, dated.length - keep));
}
