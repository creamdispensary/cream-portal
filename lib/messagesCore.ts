/** Pure rules for banner messages (no database), so they can be tested. */
export const MAX_MESSAGE = 500;

export const splitAudience = (v: string | null | undefined): string[] => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/** Empty audience = everyone. */
export const isForUser = (audience: string | null | undefined, userId: string): boolean => {
  const ids = splitAudience(audience);
  return ids.length === 0 || ids.includes(userId);
};

export function validateMessage(body: unknown, audienceIds: string[], knownIds: Set<string>):
  { ok: true; body: string; audience: string } | { ok: false; error: string } {
  const text = String(body ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return { ok: false, error: "Write a message first." };
  if (text.length > MAX_MESSAGE) return { ok: false, error: `Keep the message under ${MAX_MESSAGE} characters (it is ${text.length}).` };
  const ids = Array.from(new Set(audienceIds.filter(Boolean)));
  if (ids.some((id) => !knownIds.has(id))) return { ok: false, error: "One of the selected people could not be found." };
  return { ok: true, body: text, audience: ids.join(",") };
}

/** Who should see a message: everyone active, or the active people picked. */
export function recipientIds(audience: string, activeIds: string[]): string[] {
  const ids = splitAudience(audience);
  return ids.length === 0 ? activeIds : activeIds.filter((id) => ids.includes(id));
}

export const audienceLabel = (audience: string, names: Map<string, string>): string => {
  const ids = splitAudience(audience);
  if (ids.length === 0) return "Everyone";
  if (ids.length <= 2) return ids.map((i) => names.get(i) ?? "Former employee").join(", ");
  return `${ids.length} people`;
};
