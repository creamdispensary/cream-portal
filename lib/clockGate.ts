import { createHash, randomBytes } from "crypto";
import { cookies, headers } from "next/headers";
import { prisma } from "./db";
import { BLOCKED_MESSAGE, clientIp, decideClockIn, splitIps, type GateResult } from "./clockGateCore";
import { getStatus, setStatus } from "./monitor";

export const DEVICE_COOKIE = "cream_store_device";
const K_ON = "clockgate.on";
const K_IPS = "clockgate.ips";
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export async function gateSettings() {
  const [on, ips] = await Promise.all([getStatus(K_ON), getStatus(K_IPS)]);
  return { enforce: on === "1", storeIps: splitIps(ips) };
}
export const setGateOn = (on: boolean) => setStatus(K_ON, on ? "1" : "0");
export const setStoreIps = (ips: string[]) => setStatus(K_IPS, ips.join(","));

/** This request's address and whether it comes from an authorized store device. */
export async function requestContext() {
  const ip = clientIp(headers());
  const token = cookies().get(DEVICE_COOKIE)?.value;
  const device = token ? await prisma.clockDevice.findUnique({ where: { tokenHash: sha(token) } }) : null;
  return { ip, device };
}

/** May the person clock in right now, from where they are? */
export async function checkClockIn(): Promise<GateResult & { message: string }> {
  const s = await gateSettings();
  if (!s.enforce) return { allowed: true, why: "off", message: "" };
  const { ip, device } = await requestContext();
  const r = decideClockIn({ enforce: true, storeIps: s.storeIps, ip, deviceOk: Boolean(device) });
  return { ...r, message: r.allowed ? "" : BLOCKED_MESSAGE };
}

/** Creates a device record and returns the secret to put in that device's cookie. */
export async function newDevice(name: string, createdBy: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await prisma.clockDevice.create({ data: { name, tokenHash: sha(token), createdBy } });
  return token;
}
