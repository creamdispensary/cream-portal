/** Jersey City payroll tax: 1% of gross wages of employees who do NOT live in Jersey City. */
export const parseZips = (list: string): string[] =>
  (list.match(/\d{5}/g) ?? []);

export const cleanZip = (z: string | null | undefined): string => (z ?? "").trim().slice(0, 5);

export type JcStatus = "resident" | "nonresident" | "unknown";

/** No zip on file -> "unknown" (we can't tell, so it is flagged rather than guessed). */
export function jcStatus(zip: string | null | undefined, jcZips: string): JcStatus {
  const z = cleanZip(zip);
  if (!/^\d{5}$/.test(z)) return "unknown";
  return parseZips(jcZips).includes(z) ? "resident" : "nonresident";
}

export const jcTaxApplies = (zip: string | null | undefined, jcZips: string) => jcStatus(zip, jcZips) === "nonresident";
