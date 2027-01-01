import { describe, expect, it } from "vitest";
import { manualNoteFileName, manualNoteLines, manualNotePdf, validateManualNote } from "../lib/noteToFileCore";

const ok = { employeeName: "John Walker", position: "BudTend.", incidentDate: "2026-12-01", noteDate: "2026-12-06", managerName: "Heinrich", description: "Arrived 40 minutes late.\nDid not call ahead.", actionTaken: "", futureNotes: "" };

describe("Note To File", () => {
  it("accepts a complete note and trims it", () => {
    const r = validateManualNote({ ...ok, description: "  text  " }, "2026-12-06");
    expect(r.ok && r.value.description).toBe("text");
  });
  it("rejects missing or impossible input", () => {
    expect(validateManualNote({ ...ok, employeeName: "" }, "2026-12-06")).toMatchObject({ ok: false });
    expect(validateManualNote({ ...ok, description: " " }, "2026-12-06")).toMatchObject({ ok: false });
    expect(validateManualNote({ ...ok, incidentDate: "2026-12-09" }, "2026-12-06")).toMatchObject({ ok: false, error: expect.stringMatching(/future/) });
    expect(validateManualNote({ ...ok, noteDate: "2026-11-30" }, "2026-12-06")).toMatchObject({ ok: false, error: expect.stringMatching(/before/) });
    expect(validateManualNote({ ...ok, managerName: "" }, "2026-12-06")).toMatchObject({ ok: false });
  });
  it("lays the form out in order, with defaults for the optional parts", () => {
    const t = manualNoteLines(ok).map((l) => l.text);
    expect(t).toContain("Employee: John Walker");
    expect(t).toContain("Position: BudTend.");
    expect(t).toContain("Manager / Supervisor: Heinrich");
    expect(t).toContain("None noted.");
    expect(t).toContain("None.");
    expect(t.indexOf("Did not call ahead.")).toBeGreaterThan(t.indexOf("Description of incident"));
  });
  it("builds a real PDF, even with curly quotes and accents", () => {
    const pdf = manualNotePdf({ ...ok, description: "She said “I’m sorry” – café" });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1")).toContain("I'm sorry");
    expect(pdf.toString("latin1")).toContain("cafe");
  });
  it("gives each note its own file name", () => {
    expect(manualNoteFileName("2026-12-01", "2026-12-06", "151405")).toBe("Note to File - Incident 2026-12-01 - Written 2026-12-06 151405.pdf");
  });
});

import { warningLabel, warningLines } from "../lib/noteToFileCore";
describe("Warnings", () => {
  const base = { employeeName: "John Walker", position: "BudTend.", incidentDate: "2026-12-01", noteDate: "2026-12-06", managerName: "Heinrich", description: "Late 40 minutes.", actionTaken: "", futureNotes: "", warningType: "WRITTEN", policy: "Attendance", priorWarnings: "", improvement: "On time every shift, starting now.", consequences: "Final warning." };
  it("needs policy, improvement and consequences (consequences optional when verbal)", () => {
    expect(validateManualNote(base, "2026-12-06")).toMatchObject({ ok: true });
    expect(validateManualNote({ ...base, policy: "" }, "2026-12-06")).toMatchObject({ ok: false });
    expect(validateManualNote({ ...base, improvement: "" }, "2026-12-06")).toMatchObject({ ok: false });
    expect(validateManualNote({ ...base, consequences: "" }, "2026-12-06")).toMatchObject({ ok: false });
    expect(validateManualNote({ ...base, warningType: "VERBAL", consequences: "" }, "2026-12-06")).toMatchObject({ ok: true });
    expect(validateManualNote({ ...base, warningType: "BOGUS" }, "2026-12-06")).toMatchObject({ ok: false });
  });
  it("lays out the standard form with signature lines and a second page", () => {
    const t = warningLines(base).map((l) => l.text);
    expect(t).toContain("CREAM  -  EMPLOYEE WARNING NOTICE");
    expect(t).toContain("Written Warning");
    expect(t).toContain("None on record.");
    expect(t.some((x) => x.startsWith("Employee signature:"))).toBe(true);
    expect(t.some((x) => x.startsWith("Manager signature:"))).toBe(true);
    expect(t).toContain("\f");
  });
  it("names the file by type, builds a multi-page PDF, and plain notes are unchanged", () => {
    expect(manualNoteFileName("2026-12-01", "2026-12-06", "101010", "FINAL")).toMatch(/^Final Written Warning - Incident/);
    expect(manualNoteFileName("2026-12-01", "2026-12-06", "101010")).toMatch(/^Note to File - Incident/);
    expect(warningLabel("")).toBe("");
    const pdf = manualNotePdf(base);
    expect(pdf.toString("latin1")).toContain("/Count 2");
    expect(validateManualNote({ ...ok, policy: "x", warningType: "" }, "2026-12-06")).toMatchObject({ ok: true, value: { policy: "" } });
  });
});
