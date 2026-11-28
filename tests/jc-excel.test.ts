import { describe, expect, it } from "vitest";
import { DEFAULT_JC_ZIPS, DEFAULT_PAYROLL_SETTINGS as S, employerTaxes } from "@/lib/payroll";
import { jcStatus, parseZips } from "@/lib/jc";
import { payPeriodsBetween, pruneExcel } from "@/lib/excelPlan";
import { applyToRows, parseCellBody, type ShiftRow } from "@/lib/cellDraft";
import { parseContact } from "@/lib/contact";

describe("Jersey City payroll tax", () => {
  it("1% of gross for non-residents only", () => {
    expect(employerTaxes(100_000, 0, S, true).jcPayroll).toBe(1000);
    expect(employerTaxes(100_000, 0, S, false).jcPayroll).toBe(0);
    const a = employerTaxes(100_000, 0, S, false).total;
    expect(employerTaxes(100_000, 0, S, true).total).toBe(a + 1000);
  });
  it("classifies by zip", () => {
    expect(jcStatus("07302", DEFAULT_JC_ZIPS)).toBe("resident");
    expect(jcStatus("07302-1234", DEFAULT_JC_ZIPS)).toBe("resident");
    expect(jcStatus("07030", DEFAULT_JC_ZIPS)).toBe("nonresident"); // Hoboken
    expect(jcStatus("", DEFAULT_JC_ZIPS)).toBe("unknown");
    expect(parseZips("07302, 07304 x")).toEqual(["07302", "07304"]);
  });
});

describe("excel plan", () => {
  it("lists pay periods and prunes old copies", () => {
    const p = payPeriodsBetween("2026-11-02", "2026-11-22");
    expect(p.map((x) => x.start)).toEqual(["2026-11-02", "2026-11-16"]);
    const files = Array.from({ length: 5 }, (_, i) => `cream-data-2026-11-0${i + 1}.xlsx`).concat("cream-data-latest.xlsx");
    expect(pruneExcel(files, 3)).toEqual(["cream-data-2026-11-01.xlsx", "cream-data-2026-11-02.xlsx"]);
  });
});

describe("schedule draft", () => {
  const row = (id: string, slot: string, s: number, e: number): ShiftRow => ({ id, date: "2026-11-23", userId: "u1", nameOnSheet: "Aja", jobTitle: "BudTend.", slot, startMin: s, endMin: e, label: "", col: 0 });
  it("applies staged edits in order without touching the saved rows", () => {
    const saved = [row("a", "OPEN", 540, 1020)];
    const p = parseCellBody({ date: "2026-11-23", name: "Aja", userId: "u1", slot: "OPEN", op: "shift", start: "10:00", end: "18:00" });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const after = applyToRows(saved, p.body, p.op);
    expect(saved[0].startMin).toBe(540);
    expect(after).toHaveLength(1);
    expect(after[0].startMin).toBe(600);
  });
  it("PTO needs hours", () => {
    expect(parseCellBody({ date: "2026-11-23", name: "Aja", slot: "OPEN", op: "pto" }).ok).toBe(false);
  });
});

describe("contact", () => {
  const f = (o: Record<string, string>) => { const d = new FormData(); Object.entries(o).forEach(([k, v]) => d.set(k, v)); return d; };
  it("validates zip, state, phone", () => {
    expect(parseContact(f({ addrZip: "0730" })).ok).toBe(false);
    expect(parseContact(f({ addrState: "New" })).ok).toBe(false);
    expect(parseContact(f({ phone: "123" })).ok).toBe(false);
    const ok = parseContact(f({ addrZip: "07030", addrState: "nj", phone: "(201) 555-0123" }));
    expect(ok.ok && ok.value!.addrState).toBe("NJ");
  });
});
