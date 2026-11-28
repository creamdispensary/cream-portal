export const stamp = (d: Date) => d.toISOString().replace(/[:.]/g, "-");
export const backupName = (d: Date) => `cream-${stamp(d)}.db`;

/** Pure: which backup files should be deleted? Keeps the newest `hourly`, plus the newest one of each of the last `daily` days. */
export function pruneList(names: string[], hourly = 48, daily = 30): string[] {
  const sorted = names.filter((n) => /^cream-.*\.db$/.test(n)).sort().reverse(); // newest first
  const keep = new Set(sorted.slice(0, hourly));
  const days = new Set<string>();
  for (const n of sorted) {
    const day = n.slice(6, 16); // YYYY-MM-DD
    if (!days.has(day) && days.size < daily) { days.add(day); keep.add(n); }
  }
  return sorted.filter((n) => !keep.has(n));
}
