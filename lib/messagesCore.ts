import { isValidDate, nyLocalToUtc } from "./time";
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

/** "Right away" -> null; "later" -> the New York date + time as a moment, which must be in the future (within a year). */
export function parsePostAt(mode: unknown, date: unknown, time: unknown, now = new Date()): { ok: true; postAt: Date | null } | { ok: false; error: string } {
  if (String(mode ?? "now") !== "later") return { ok: true, postAt: null };
  const d = String(date ?? "").trim();
  const t = String(time ?? "").trim();
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!isValidDate(d) || !m || Number(m[1]) > 23 || Number(m[2]) > 59) return { ok: false, error: "Pick the date and time to post it, or choose “Right away”." };
  const at = nyLocalToUtc(d, Number(m[1]), Number(m[2]));
  if (at.getTime() < now.getTime() + 60_000) return { ok: false, error: "That time has already passed. Pick a time in the future, or choose “Right away”." };
  if (at.getTime() > now.getTime() + 366 * 86_400_000) return { ok: false, error: "Pick a date within the next year." };
  return { ok: true, postAt: at };
}

/** Shows on dashboards: not scheduled for later, or its time has come. */
export const isLiveAt = (postAt: Date | null, now = new Date()) => !postAt || postAt.getTime() <= now.getTime();
