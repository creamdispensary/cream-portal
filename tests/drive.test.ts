import { describe, expect, it } from "vitest";
import { driveConfigured, multipartBody, pruneByDate, q } from "@/lib/driveCore";

describe("drive helpers", () => {
  it("builds a multipart upload body", () => {
    const b = multipartBody("BND", { name: "a.xlsx", parents: ["p"] }, Buffer.from("DATA"), "text/plain").toString();
    expect(b).toContain('{"name":"a.xlsx","parents":["p"]}');
    expect(b).toContain("DATA");
    expect(b.endsWith("--BND--")).toBe(true);
  });
  it("prunes only old dated copies and never the latest file", () => {
    const files = ["cream-data-latest.xlsx", "cream-data-2026-11-01.xlsx", "cream-data-2026-11-02.xlsx", "cream-data-2026-11-03.xlsx", "cream-db-2026-11-01.json.gz"].map((name) => ({ name }));
    expect(pruneByDate(files, "cream-data-", 2).map((f) => f.name)).toEqual(["cream-data-2026-11-01.xlsx"]);
    expect(pruneByDate(files, "cream-db-", 2)).toEqual([]);
  });
  it("detects configuration and escapes queries", () => {
    expect(driveConfigured({})).toBe(false);
    expect(driveConfigured({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", GOOGLE_REFRESH_TOKEN: "c" })).toBe(true);
    expect(q("Bob's")).toBe("Bob\\'s");
  });
});
