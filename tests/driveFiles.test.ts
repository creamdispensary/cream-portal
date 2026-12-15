import { describe, expect, it } from "vitest";
import { canSeeDrivePath, cleanDriveName, exportPlan, fmtFileSize, inlineSafe, isPortalName, isProtected, fileKind } from "../lib/driveCore";

describe("Files page rules", () => {
  it("hides HR & Employee Records (and everything inside) from non-admins", () => {
    expect(canSeeDrivePath(["HR & Employee Records"], false)).toBe(false);
    expect(canSeeDrivePath(["HR & Employee Records", "Employees - Active", "Jane"], false)).toBe(false);
    expect(canSeeDrivePath(["HR & Employee Records", "Employees - Active"], true)).toBe(true);
    expect(canSeeDrivePath(["CREAM Portal", "HR & Employee Records", "x"], false)).toBe(false);
    expect(canSeeDrivePath(["Schedules"], false)).toBe(true);
    expect(canSeeDrivePath([], false)).toBe(true);
  });
  it("formats sizes", () => {
    expect(fmtFileSize("188416")).toBe("184 KB");
    expect(fmtFileSize(undefined)).toBe("—");
    expect(fmtFileSize(500)).toBe("500 B");
    expect(fmtFileSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
  it("exports Google Sheets to xlsx and Docs to pdf; passes other files through", () => {
    expect(exportPlan("application/vnd.google-apps.spreadsheet", "Budget")).toMatchObject({ filename: "Budget.xlsx", exportMime: expect.stringContaining("spreadsheetml") });
    expect(exportPlan("application/vnd.google-apps.document", "Memo").filename).toBe("Memo.pdf");
    expect(exportPlan("application/pdf", "a.pdf")).toEqual({ mime: "application/pdf", filename: "a.pdf" });
  });
  it("only shows safe types in the browser", () => {
    expect(inlineSafe("application/pdf")).toBe(true);
    expect(inlineSafe("text/html")).toBe(false);
    expect(inlineSafe("image/svg+xml")).toBe(false);
  });
  it("cleans names and protects the folders the portal looks up by name", () => {
    expect(cleanDriveName("  New\u0000  folder ")).toBe("New folder");
    expect(cleanDriveName("   ")).toBeNull();
    expect(cleanDriveName("x".repeat(201))).toBeNull();
    expect(isPortalName("Schedules")).toBe(true);
    expect(isPortalName("Holiday photos")).toBe(false);
  });
  it("protects portal folders and the top folder from move/delete", () => {
    expect(isProtected("Backups", "x", {})).toBe(true);
    expect(isProtected("Photos", "abc", { DRIVE_FOLDER_ID: "abc" })).toBe(true);
    expect(isProtected("Photos", "abc", {})).toBe(false);
  });
  it("sorts items into icon-view kinds", () => {
    expect(fileKind("application/pdf", "a")).toBe("pdf");
    expect(fileKind("application/vnd.google-apps.folder", "x")).toBe("folder");
    expect(fileKind("image/png", "x.png")).toBe("image");
    expect(fileKind("application/octet-stream", "pay.xlsx")).toBe("sheet");
    expect(fileKind("application/zip", "a.zip")).toBe("other");
  });
});
