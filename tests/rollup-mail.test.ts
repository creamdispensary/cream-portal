import { describe, expect, it } from "vitest";
import { monthKey, monthLabel, periodLabel, rollupByMonth } from "@/lib/excelRollup";
import { emailNote, recipientsFor } from "@/lib/mailRecipients";

describe("rollups", () => {
  it("labels months and pay periods", () => {
    expect(monthKey("2026-12-02")).toBe("2026-12");
    expect(monthLabel("2026-12")).toBe("December 2026");
    expect(periodLabel("2026-11-09")).toBe("2026-11-02 to 2026-11-15");
  });
  it("tallies per employee per month, newest month first", () => {
    const rows = rollupByMonth({
      entries: [
        { name: "Aja", date: "2026-11-09", minutes: 480 },
        { name: "Aja", date: "2026-11-09", minutes: 60 },
        { name: "Aja", date: "2026-12-01", minutes: 300 },
        { name: "Ben", date: "2026-11-10", minutes: 240 },
      ],
      sick: [{ name: "Aja", date: "2026-11-10", kind: "SICK", hours: 8 }, { name: "Aja", date: "2026-11-11", kind: "PTO", hours: 8 }, { name: "Aja", date: "2026-11-12", kind: "NO_SHOW", hours: 8 }],
      offDays: [{ name: "Ben", date: "2026-12-05" }, { name: "Ben", date: "2026-12-06" }],
    });
    expect(rows.map((r) => `${r.month} ${r.name}`)).toEqual(["2026-12 Aja", "2026-12 Ben", "2026-11 Aja", "2026-11 Ben"]);
    const novAja = rows.find((r) => r.month === "2026-11" && r.name === "Aja")!;
    expect(novAja).toMatchObject({ hours: 9, daysWorked: 1, sickHours: 8, ptoHours: 8 });
    expect(rows.find((r) => r.month === "2026-12" && r.name === "Ben")!.timeOffDays).toBe(2);
  });
});

describe("time-off email recipients", () => {
  it("sends To the requester and Cc every manager, no duplicates", () => {
    const r = recipientsFor("Aja@x.com", ["john@x.com", "AJA@x.com", "nicole@x.com", "john@x.com"], "info@x.com");
    expect(r).toEqual({ to: "Aja@x.com", cc: ["john@x.com", "nicole@x.com"] });
  });
  it("when the requester is the only manager, nobody is copied twice", () => {
    expect(recipientsFor("h@x.com", ["h@x.com"])).toEqual({ to: "h@x.com", cc: [] });
  });
  it("falls back to the alert address if there are no other managers", () => {
    expect(recipientsFor("h@x.com", ["h@x.com"], "info@x.com")).toEqual({ to: "h@x.com", cc: ["info@x.com"] });
  });
  it("never claims an email went out when it did not", () => {
    expect(emailNote("SENT")).toMatch(/Emailed/);
    expect(emailNote("LOGGED")).toMatch(/No email was sent/);
    expect(emailNote("FAILED")).toMatch(/could not be sent/);
  });
});
