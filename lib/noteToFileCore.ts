/** Pure rules and layout for the manager-written Note To File (no database, no network). */
import { buildPdf } from "./shiftAlertsCore";
import { fmtDateLong, isValidDate } from "./time";

export type ManualNote = {
  employeeName: string; position: string; incidentDate: string; noteDate: string;
  managerName: string; description: string; actionTaken: string; futureNotes: string;
};

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);

/** Checks what the manager typed. `today` is YYYY-MM-DD in New York. */
export function validateManualNote(raw: Record<string, unknown>, today: string): { ok: true; value: ManualNote } | { ok: false; error: string } {
  const v: ManualNote = {
    employeeName: clean(raw.employeeName, 200), position: clean(raw.position, 120),
    incidentDate: clean(raw.incidentDate, 10), noteDate: clean(raw.noteDate, 10), managerName: clean(raw.managerName, 120),
    description: clean(raw.description, 4000), actionTaken: clean(raw.actionTaken, 2000), futureNotes: clean(raw.futureNotes, 2000),
  };
  if (!v.employeeName) return { ok: false, error: "Pick an employee." };
  if (!isValidDate(v.incidentDate)) return { ok: false, error: "Enter the date of the incident." };
  if (v.incidentDate > today) return { ok: false, error: "The date of the incident can't be in the future." };
  if (!isValidDate(v.noteDate)) return { ok: false, error: "Enter the date of the note." };
  if (v.noteDate < v.incidentDate) return { ok: false, error: "The date of the note can't be before the date of the incident." };
  if (!v.managerName) return { ok: false, error: "Enter the manager or supervisor's name." };
  if (!v.description) return { ok: false, error: "Describe the incident." };
  return { ok: true, value: v };
}

const para = (text: string) => text.split("\n").map((t) => ({ text: t }));

/** Lines for the PDF, in the order of the form. */
export function manualNoteLines(n: ManualNote): { text: string; bold?: boolean }[] {
  return [
    { text: "CREAM  -  NOTE TO FILE", bold: true },
    { text: "" },
    { text: `Employee: ${n.employeeName}` },
    { text: `Position: ${n.position || "-"}` },
    { text: `Date of incident: ${fmtDateLong(n.incidentDate)}` },
    { text: `Date of note: ${fmtDateLong(n.noteDate)}` },
    { text: `Manager / Supervisor: ${n.managerName}` },
    { text: "" },
    { text: "Description of incident", bold: true },
    ...para(n.description),
    { text: "" },
    { text: "Action taken (if any)", bold: true },
    ...para(n.actionTaken || "None noted."),
    { text: "" },
    { text: "Notes for future reference", bold: true },
    ...para(n.futureNotes || "None."),
    { text: "" },
    { text: "" },
    { text: "Manager signature: ______________________________   Date: ______________" },
    { text: "" },
    { text: "Employee signature: _____________________________   Date: ______________" },
  ];
}

export const manualNotePdf = (n: ManualNote) => buildPdf(manualNoteLines(n));

/** Unique per note, so two notes about the same day never overwrite each other. `at` = when it was written (New York clock parts). */
export const manualNoteFileName = (incidentDate: string, noteDate: string, hhmmss: string) =>
  `Note to File - Incident ${incidentDate} - Written ${noteDate} ${hhmmss}.pdf`;
