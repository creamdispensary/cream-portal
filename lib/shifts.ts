export const SHIFT_ORDER = ["OPEN", "MID", "CLOSE"] as const;
export const SHIFT_NAMES = { OPEN: "Opening", MID: "Mid-day", CLOSE: "Closing" } as const;
export type ShiftCode = (typeof SHIFT_ORDER)[number];

/** Canonical stored form: "FULL" or comma list in Opening, Mid-day, Closing order. Returns null if invalid/empty. */
export function normalizeShifts(input: string): string | null {
  const parts = input.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.includes("FULL")) return "FULL";
  if (!parts.every((p) => (SHIFT_ORDER as readonly string[]).includes(p))) return null;
  const set = SHIFT_ORDER.filter((c) => parts.includes(c));
  return set.length === 3 ? "FULL" : set.join(",");
}

/** "Full Day", "Opening", "Opening & Mid-day"... (also reads old single-value rows). */
export function describeShifts(stored: string): string {
  const n = normalizeShifts(stored);
  if (n === null) return stored;
  if (n === "FULL") return "Full Day";
  return n.split(",").map((c) => SHIFT_NAMES[c as ShiftCode]).join(" & ");
}
