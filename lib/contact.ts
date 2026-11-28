/** Address + phone fields shared by the Employees form and the employee's own profile. */
export type Contact = { phone: string; addrLine1: string; addrLine2: string; addrCity: string; addrState: string; addrZip: string };

export function parseContact(f: FormData): { ok: boolean; error: string; value?: Contact } {
  const g = (k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max);
  const zip = g("addrZip", 10);
  if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) return { ok: false, error: "Zip code must be 5 digits (like 07302)." };
  const state = g("addrState", 40).toUpperCase();
  if (state && !/^[A-Z]{2}$/.test(state)) return { ok: false, error: "State must be a 2-letter code (like NJ)." };
  const phone = g("phone", 25);
  if (phone && phone.replace(/\D/g, "").length < 10) return { ok: false, error: "Phone number needs at least 10 digits." };
  return { ok: true, error: "", value: { phone, addrLine1: g("addrLine1", 120), addrLine2: g("addrLine2", 120), addrCity: g("addrCity", 80), addrState: state, addrZip: zip } };
}
