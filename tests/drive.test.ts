import { describe, expect, it } from "vitest";
import { classifyLegacy, DAILY_PREFIX, dailyName, dbName, DB_PREFIX, driveConfigured, multipartBody, pruneByDate, q } from "@/lib/driveCore";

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
  it("prunes the new named copies and keeps the master", () => {
    const files = [dailyName("2026-12-01"), dailyName("2026-12-02"), dailyName("2026-12-03"), "CREAM Master Data.xlsx"].map((name) => ({ name }));
    expect(pruneByDate(files, DAILY_PREFIX, 2).map((f) => f.name)).toEqual([dailyName("2026-12-01")]);
    expect(pruneByDate([{ name: dbName("2026-12-01") }, { name: dbName("2026-12-02") }], DB_PREFIX, 1).map((f) => f.name)).toEqual([dbName("2026-12-01")]);
  });
  it("sorts the first version's loose files", () => {
    expect(classifyLegacy("cream-data-latest.xlsx")).toBe("latest");
    expect(classifyLegacy("cream-data-2026-12-02.xlsx")).toBe("daily");
    expect(classifyLegacy("cream-db-2026-12-02.json.gz")).toBe("db");
    expect(classifyLegacy("My notes.docx")).toBeNull();
    expect(classifyLegacy("CREAM Master Data.xlsx")).toBeNull();
  });
});
