/** Pure rules and layout for the manager-written Note To File (no database, no network). */
import { buildPdf } from "./shiftAlertsCore";
import { fmtDateLong, isValidDate } from "./time";

export type ManualNote = {
  employeeName: string; position: string; incidentDate: string; noteDate: string;
  managerName: string; description: string; actionTaken: string; futureNotes: string;
  warningType?: string; policy?: string; priorWarnings?: string; improvement?: string; consequences?: string;
};

/** "" = ordinary Note To File. */
export const WARNING_TYPES = ["VERBAL", "WRITTEN", "SECOND", "FINAL"] as const;
export const WARNING_LABEL: Record<string, string> = { VERBAL: "Verbal Warning", WRITTEN: "Written Warning", SECOND: "Second Written Warning", FINAL: "Final Written Warning" };
export const warningLabel = (t: string | null | undefined) => (t ? WARNING_LABEL[t] ?? "" : "");

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);

/** Checks what the manager typed. `today` is YYYY-MM-DD in New York. */
export function validateManualNote(raw: Record<string, unknown>, today: string): { ok: true; value: ManualNote } | { ok: false; error: string } {
  const v: ManualNote = {
    employeeName: clean(raw.employeeName, 200), position: clean(raw.position, 120),
    incidentDate: clean(raw.incidentDate, 10), noteDate: clean(raw.noteDate, 10), managerName: clean(raw.managerName, 120),
    description: clean(raw.description, 4000), actionTaken: clean(raw.actionTaken, 2000), futureNotes: clean(raw.futureNotes, 2000),
    warningType: clean(raw.warningType, 10), policy: clean(raw.policy, 600), priorWarnings: clean(raw.priorWarnings, 1500),
    improvement: clean(raw.improvement, 2000), consequences: clean(raw.consequences, 1500),
  };
  if (v.warningType && !(WARNING_TYPES as readonly string[]).includes(v.warningType)) return { ok: false, error: "Pick the type of warning." };
  if (!v.warningType) { v.policy = ""; v.priorWarnings = ""; v.improvement = ""; v.consequences = ""; }
  if (!v.employeeName) return { ok: false, error: "Pick an employee." };
  if (!isValidDate(v.incidentDate)) return { ok: false, error: "Enter the date of the incident." };
  if (v.incidentDate > today) return { ok: false, error: "The date of the incident can't be in the future." };
  if (!isValidDate(v.noteDate)) return { ok: false, error: "Enter the date of the note." };
  if (v.noteDate < v.incidentDate) return { ok: false, error: "The date of the note can't be before the date of the incident." };
  if (!v.managerName) return { ok: false, error: "Enter the manager or supervisor's name." };
  if (!v.description) return { ok: false, error: "Describe the incident." };
  if (v.warningType) {
    if (!v.policy) return { ok: false, error: "Enter the policy or standard that was violated." };
    if (!v.improvement) return { ok: false, error: "Enter the improvement expected, and by when." };
    if (v.warningType !== "VERBAL" && !v.consequences) return { ok: false, error: "Enter what happens if it is not corrected." };
  }
  return { ok: true, value: v };
}

const para = (text: string) => text.split("\n").map((t) => ({ text: t }));

/** Lines for the PDF, in the order of the form. */
export function manualNoteLines(n: ManualNote): { text: string; bold?: boolean }[] {
  if (n.warningType) return warningLines(n);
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

/** The standard warning form: facts, policy, history, expectations, consequences, then acknowledgement and signatures. */
export function warningLines(n: ManualNote): { text: string; bold?: boolean }[] {
  const verbal = n.warningType === "VERBAL";
  const blank = { text: "" };
  return [
    { text: "CREAM  -  EMPLOYEE WARNING NOTICE", bold: true },
    { text: warningLabel(n.warningType) + (verbal ? "  (documented)" : ""), bold: true },
    blank,
    { text: `Employee: ${n.employeeName}` },
    { text: `Position: ${n.position || "-"}` },
    { text: `Manager / Supervisor: ${n.managerName}` },
    { text: `Date of incident: ${fmtDateLong(n.incidentDate)}` },
    { text: `Date of warning: ${fmtDateLong(n.noteDate)}` },
    blank,
    { text: "Policy or standard violated", bold: true },
    ...para(n.policy || "-"),
    blank,
    { text: "Description of incident (what happened, when and where)", bold: true },
    ...para(n.description),
    blank,
    { text: "Previous warnings or coaching on this issue", bold: true },
    ...para(n.priorWarnings || "None on record."),
    blank,
    { text: "Improvement expected, and by when", bold: true },
    ...para(n.improvement || "-"),
    blank,
    { text: "Consequences if not corrected", bold: true },
    ...para(n.consequences || (verbal ? "Further violations may lead to a written warning and further disciplinary action, up to and including termination." : "-")),
    ...(n.actionTaken ? [blank, { text: "Other action taken", bold: true }, ...para(n.actionTaken)] : []),
    { text: "\f" },
    { text: `${warningLabel(n.warningType)} - ${n.employeeName} - ${fmtDateLong(n.noteDate)} (page 2 of 2)`, bold: true },
    blank,
    { text: "Employee comments (optional)", bold: true },
    { text: "" }, { text: "______________________________________________________________________________" },
    { text: "" }, { text: "______________________________________________________________________________" },
    { text: "" }, { text: "______________________________________________________________________________" },
    { text: "" }, { text: "______________________________________________________________________________" },
    blank,
    { text: "[  ] I disagree with this warning        [  ] Employee refused to sign" },
    blank,
    { text: "Acknowledgement", bold: true },
    { text: "My signature shows that this warning was explained to me and that I received a copy. It does not necessarily mean that I agree with it. I understand what is expected of me and the consequences if it is not corrected." },
    blank, blank,
    { text: "Employee signature: _____________________________   Date: ______________" },
    blank, blank,
    { text: "Manager signature: ______________________________   Date: ______________" },
    blank, blank,
    { text: "Witness (if the employee refused to sign)" },
    { text: "Name: _______________________  Signature: ______________________   Date: ____________" },
    blank,
    { text: "Copy given to employee: [  ] Yes     Original kept in the employee's file." },
  ];
}

export const manualNotePdf = (n: ManualNote) => buildPdf(manualNoteLines(n));

/** Unique per note, so two notes about the same day never overwrite each other. `at` = when it was written (New York clock parts). */
export const manualNoteFileName = (incidentDate: string, noteDate: string, hhmmss: string, warningType = "") =>
  `${warningType ? (warningLabel(warningType) || "Warning") : "Note to File"} - Incident ${incidentDate} - Written ${noteDate} ${hhmmss}.pdf`;
