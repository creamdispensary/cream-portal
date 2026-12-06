import { describe, expect, it } from "vitest";
import {
  breakDatesDue, breakVerdict, buildNotePdf, isOverstay, noteFileName, noteFolder, overstayAt, scheduledWindow, tookBreak, wrap,
} from "@/lib/shiftAlertsCore";
import { nyLocalToUtc } from "@/lib/time";

const D = "2026-12-02";
const at = (h: number, m = 0) => nyLocalToUtc(D, h, m);
const w = (s: number, e: number) => scheduledWindow([{ startMin: s * 60, endMin: e * 60 }])!;

describe("scheduled window", () => {
  it("single shift", () => expect(w(9, 17)).toEqual({ startMin: 540, endMin: 1020, minutes: 480 }));
  it("two shifts with a gap count only the scheduled time", () => {
    const x = scheduledWindow([{ startMin: 540, endMin: 780 }, { startMin: 900, endMin: 1200 }])!;
    expect(x.minutes).toBe(240 + 300);
    expect([x.startMin, x.endMin]).toEqual([540, 1200]);
  });
  it("overlapping rows are not double counted", () => {
    expect(scheduledWindow([{ startMin: 540, endMin: 900 }, { startMin: 780, endMin: 1020 }])!.minutes).toBe(480);
  });
  it("overnight shift runs past midnight", () => expect(scheduledWindow([{ startMin: 1200, endMin: 120 }])).toEqual({ startMin: 1200, endMin: 1560, minutes: 360 }));
  it("label-only rows give no window", () => expect(scheduledWindow([{ startMin: null, endMin: null }])).toBeNull());
});

describe("4-hour overstay", () => {
  const win = w(9, 17); // ends 5pm
  it("fires exactly 4 hours after the scheduled end", () => {
    expect(overstayAt(D, win).getTime()).toBe(at(21).getTime());
    expect(isOverstay({ clockIn: at(9), clockOut: null }, D, win, at(20, 59))).toBe(false);
    expect(isOverstay({ clockIn: at(9), clockOut: null }, D, win, at(21))).toBe(true);
  });
  it("never for someone who clocked out, or with no schedule", () => {
    expect(isOverstay({ clockIn: at(9), clockOut: at(17) }, D, win, at(23))).toBe(false);
    expect(isOverstay({ clockIn: at(9), clockOut: null }, D, null, at(23))).toBe(false);
  });
  it("overnight shift ends the next morning", () => {
    const night = scheduledWindow([{ startMin: 20 * 60, endMin: 2 * 60 }])!;
    expect(overstayAt(D, night).getTime()).toBe(nyLocalToUtc("2026-12-03", 6, 0).getTime());
  });
  it("is DST-safe (spring forward 2026-03-08)", () => {
    expect(overstayAt("2026-03-08", w(9, 17)).toISOString()).toBe(nyLocalToUtc("2026-03-08", 21, 0).toISOString());
  });
});

describe("break detection", () => {
  const win = w(9, 18);
  it("clock out 20+ minutes then back in is a break", () => {
    expect(tookBreak([{ clockIn: at(9), clockOut: at(13) }, { clockIn: at(13, 20), clockOut: at(18) }], D, win)).toBe(true);
  });
  it("19 minutes is not a break", () => {
    expect(tookBreak([{ clockIn: at(9), clockOut: at(13) }, { clockIn: at(13, 19), clockOut: at(18) }], D, win)).toBe(false);
  });
  it("a gap outside the scheduled hours does not count", () => {
    expect(tookBreak([{ clockIn: at(7), clockOut: at(8) }, { clockIn: at(8, 30), clockOut: at(18) }], D, win)).toBe(false);
  });
  it("one continuous punch is no break", () => expect(tookBreak([{ clockIn: at(9), clockOut: at(18) }], D, win)).toBe(false));
});

describe("break verdict", () => {
  const win = w(9, 18);
  it("alerts: scheduled 9h, worked straight through", () => {
    expect(breakVerdict([{ clockIn: at(9), clockOut: at(18) }], D, win)).toMatchObject({ alert: true, workedMin: 540 });
  });
  it("no alert when a break was taken", () => {
    expect(breakVerdict([{ clockIn: at(9), clockOut: at(13) }, { clockIn: at(13, 30), clockOut: at(18) }], D, win).alert).toBe(false);
  });
  it("no alert under 6 scheduled hours", () => {
    expect(breakVerdict([{ clockIn: at(9), clockOut: at(14) }], D, w(9, 14)).alert).toBe(false);
  });
  it("exactly 6 scheduled hours is covered", () => {
    expect(breakVerdict([{ clockIn: at(9), clockOut: at(15) }], D, w(9, 15)).alert).toBe(true);
  });
  it("no alert if they did not work, left early, or are still clocked in", () => {
    expect(breakVerdict([], D, win).alert).toBe(false);
    expect(breakVerdict([{ clockIn: at(9), clockOut: at(13) }], D, win).alert).toBe(false);
    expect(breakVerdict([{ clockIn: at(9), clockOut: null }], D, win).alert).toBe(false);
  });
});

describe("8am timing", () => {
  it("nothing before 8am", () => expect(breakDatesDue("2026-12-03", 7, "2026-12-01")).toEqual([]));
  it("at 8am it asks about yesterday and catches up on earlier days", () => {
    expect(breakDatesDue("2026-12-03", 8, "2026-11-01")).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
  });
  it("never goes back before the go-live date", () => expect(breakDatesDue("2026-12-03", 9, "2026-12-02")).toEqual(["2026-12-02"]));
});

describe("Note To File", () => {
  it("folder and file names are safe and per employee", () => {
    expect(noteFolder("Ana / Maria: Lopez")).toBe("HR & Employee Records/Employees - Active/Ana - Maria- Lopez/Note To Files");
    expect(noteFileName(D)).toBe("Note to File - 2026-12-02 - No break taken.pdf");
  });
  it("makes a real PDF", () => {
    const pdf = buildNotePdf({ name: "Test (Person)", jobTitle: "BudTend.", date: D, w: w(9, 18), punches: [{ clockIn: at(9), clockOut: at(18) }], workedMin: 540, decidedBy: "Heinrich", decidedAt: at(8) });
    const s = pdf.toString("latin1");
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(s).toContain("Test \\(Person\\)");
    expect(s).toContain("NOT approved");
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
    const off = Number(/\n(\d{10}) 00000 n \n/.exec(s)![1]);
    expect(s.slice(off, off + 7)).toBe("1 0 obj");
  });
  it("wraps long lines", () => expect(wrap("a ".repeat(100).trim(), 20).every((l) => l.length <= 20)).toBe(true));
});
