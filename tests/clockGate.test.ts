import { describe, expect, it } from "vitest";
import { clientIp, decideClockIn, normalizeIp, splitIps } from "../lib/clockGateCore";

const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });

describe("addresses", () => {
  it("normalizes IPv4 and ignores ports", () => {
    expect(normalizeIp(" 203.0.113.7 ")).toBe("203.0.113.7");
    expect(normalizeIp("203.0.113.7:51234")).toBe("203.0.113.7");
    expect(normalizeIp("999.1.1.1")).toBeNull();
    expect(normalizeIp("")).toBeNull();
    expect(normalizeIp("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });
  it("keeps only the network half of IPv6, so rotating device addresses still match", () => {
    expect(normalizeIp("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("v6:2001:0db8:0001:0002");
    expect(normalizeIp("2001:db8:1:2:1111:2222:3333:4444")).toBe("v6:2001:0db8:0001:0002");
    expect(normalizeIp("2001:db8::1")).toBe("v6:2001:0db8:0000:0000");
    expect(normalizeIp("not an ip")).toBeNull();
  });
  it("reads the visitor's address from the platform headers, first hop first", () => {
    expect(clientIp(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(h({ "cf-connecting-ip": "198.51.100.4", "x-forwarded-for": "10.0.0.9" }))).toBe("198.51.100.4");
    expect(clientIp(h({}))).toBeNull();
  });
  it("splits a stored list", () => expect(splitIps("203.0.113.7, 203.0.113.7,junk,2001:db8::5")).toEqual(["203.0.113.7", "v6:2001:0db8:0000:0000"]));
});

describe("who may clock in", () => {
  const store = ["203.0.113.7"];
  it("everyone, anywhere, when the switch is off (the reversible part)", () => expect(decideClockIn({ enforce: false, storeIps: store, ip: "8.8.8.8", deviceOk: false })).toEqual({ allowed: true, why: "off" }));
  it("store network is allowed when on", () => expect(decideClockIn({ enforce: true, storeIps: store, ip: "203.0.113.7", deviceOk: false }).allowed).toBe(true));
  it("an authorized device is allowed even from another address", () => expect(decideClockIn({ enforce: true, storeIps: store, ip: "8.8.8.8", deviceOk: true })).toEqual({ allowed: true, why: "store-device" }));
  it("home is blocked", () => expect(decideClockIn({ enforce: true, storeIps: store, ip: "8.8.8.8", deviceOk: false })).toEqual({ allowed: false, why: "blocked" }));
  it("unknown address is blocked", () => expect(decideClockIn({ enforce: true, storeIps: store, ip: null, deviceOk: false }).allowed).toBe(false));
});
