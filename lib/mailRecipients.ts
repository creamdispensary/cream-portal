/**
 * Every time-off email goes To the person who asked and Cc every active manager (Manager and Admin),
 * with no duplicates. If there are no managers on file, the alert address is used so it never goes nowhere.
 */
export function recipientsFor(requesterEmail: string, managerEmails: string[], fallback?: string): { to: string; cc: string[] } {
  const norm = (s: string) => s.trim().toLowerCase();
  const to = requesterEmail.trim();
  const seen = new Set([norm(to)]);
  const cc: string[] = [];
  for (const m of managerEmails) {
    const n = norm(m);
    if (n && !seen.has(n)) { seen.add(n); cc.push(m.trim()); }
  }
  if (cc.length === 0 && fallback && !seen.has(norm(fallback))) cc.push(fallback.trim());
  return { to, cc };
}

/** Plain-English tail for the on-screen confirmation, so the page never claims an email went out when it did not. */
export function emailNote(status: "SENT" | "LOGGED" | "FAILED"): string {
  if (status === "SENT") return "Emailed to them and all managers.";
  if (status === "LOGGED") return "No email was sent because Microsoft email is not connected yet (see System Health).";
  return "The email could not be sent. Check System Health.";
}
