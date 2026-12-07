/** Rules for "clock in and out only at the store". Pure, so it can be tested without a server. */

/** An address in the form we compare and store. IPv6 is cut to its first 64 bits (the network part) because devices rotate the rest. */
export function normalizeIp(raw: string | null | undefined): string | null {
  let s = (raw ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith("[")) s = s.slice(1, s.indexOf("]") > 0 ? s.indexOf("]") : undefined);
  if (s.startsWith("::ffff:") && s.includes(".")) s = s.slice(7); // IPv4 carried inside IPv6
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(s)) {
    const ip = s.split(":")[0];
    const parts = ip.split(".").map(Number);
    return parts.every((n) => n >= 0 && n <= 255) ? parts.join(".") : null;
  }
  if (s.includes(":") && /^[0-9a-f:]+$/.test(s)) {
    const [head, tail = ""] = s.split("::");
    const a = head ? head.split(":") : [];
    const b = tail ? tail.split(":") : [];
    if (s.includes("::") ? a.length + b.length > 7 : a.length !== 8) return null;
    const full = s.includes("::") ? [...a, ...Array(8 - a.length - b.length).fill("0"), ...b] : a;
    if (full.some((g) => g.length === 0 || g.length > 4)) return null;
    return "v6:" + full.slice(0, 4).map((g) => g.padStart(4, "0")).join(":");
  }
  return null;
}

type HeaderGet = { get(name: string): string | null };

/** The visitor's address as the hosting platform reports it. */
export function clientIp(h: HeaderGet): string | null {
  const direct = h.get("cf-connecting-ip") || h.get("true-client-ip");
  if (direct) return normalizeIp(direct);
  const fwd = h.get("x-forwarded-for");
  if (fwd) return normalizeIp(fwd.split(",")[0]);
  return normalizeIp(h.get("x-real-ip"));
}

export const splitIps = (v: string | null | undefined): string[] => [...new Set((v ?? "").split(",").map((x) => normalizeIp(x)).filter((x): x is string => Boolean(x)))];

export type GateResult = { allowed: boolean; why: "off" | "store-network" | "store-device" | "blocked" | "not-set-up" };

/**
 * Decide whether clocking in or out is allowed.
 * - switch off: always allowed (the way back if the store address turns out to be wrong)
 * - on: allowed from the store's internet address OR on a device an admin authorized
 */
export function decideClockIn(a: { enforce: boolean; storeIps: string[]; ip: string | null; deviceOk: boolean }): GateResult {
  if (!a.enforce) return { allowed: true, why: "off" };
  if (a.deviceOk) return { allowed: true, why: "store-device" };
  if (a.ip && a.storeIps.includes(a.ip)) return { allowed: true, why: "store-network" };
  return { allowed: false, why: a.storeIps.length === 0 ? "not-set-up" : "blocked" };
}

export const BLOCKED_MESSAGE = "You can only clock in or out while you're at the store, on the store's computer or Wi-Fi. If you are at the store and still see this, ask a manager.";
