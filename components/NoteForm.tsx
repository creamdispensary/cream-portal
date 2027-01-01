"use client";
import { useState } from "react";
import { createNoteToFile } from "@/app/manager/actions";

type U = { id: string; name: string; jobTitle: string; active: boolean };
const TYPES: [string, string][] = [["", "Note To File"], ["VERBAL", "Verbal Warning"], ["WRITTEN", "Written Warning"], ["SECOND", "Second Written Warning"], ["FINAL", "Final Written Warning"]];

/** The Note To File form. Picking an employee fills in their position. */
export default function NoteForm({ users, manager, today, history }: { users: U[]; manager: string; today: string; history: Record<string, string> }) {
  const [position, setPosition] = useState("");
  const [type, setType] = useState("");
  const [prior, setPrior] = useState("");
  const [uid, setUid] = useState("");
  const warn = type !== "";
  const pick = (id: string) => { setUid(id); setPosition(users.find((u) => u.id === id)?.jobTitle ?? ""); setPrior(history[id] ?? ""); };
  const active = users.filter((u) => u.active), former = users.filter((u) => !u.active);
  return (
    <form action={createNoteToFile}>
      <div className="grid2">
        <div>
          <label htmlFor="warningType">What are you creating?</label>
          <select id="warningType" name="warningType" value={type} onChange={(e) => setType(e.target.value)}>
            {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div />
        <div>
          <label htmlFor="userId">Employee</label>
          <select id="userId" name="userId" required defaultValue="" onChange={(e) => pick(e.target.value)}>
            <option value="" disabled>Select an employee…</option>
            {active.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            {former.length > 0 && <optgroup label="Terminated">{former.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</optgroup>}
          </select>
        </div>
        <div>
          <label htmlFor="position">Position</label>
          <input id="position" name="position" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Fills in when you pick an employee" />
        </div>
        <div><label htmlFor="incidentDate">Date of incident</label><input id="incidentDate" name="incidentDate" type="date" max={today} required /></div>
        <div><label htmlFor="noteDate">{warn ? "Date of warning" : "Date of note"}</label><input id="noteDate" name="noteDate" type="date" defaultValue={today} required /></div>
        <div><label htmlFor="managerName">Manager / supervisor</label><input id="managerName" name="managerName" defaultValue={manager} required /></div>
      </div>
      {warn && (<>
        <label htmlFor="policy">Policy or standard violated</label>
        <input id="policy" name="policy" maxLength={600} required style={{ width: "100%" }} placeholder="e.g. Attendance and punctuality policy" />
      </>)}
      <label htmlFor="description">{warn ? "Description of incident (what happened, when and where). Stick to facts." : "Description of incident"}</label>
      <textarea id="description" name="description" rows={5} required maxLength={4000} style={{ width: "100%" }} />
      {warn && (<>
        <label htmlFor="priorWarnings">Previous warnings or coaching on this issue</label>
        <textarea id="priorWarnings" name="priorWarnings" rows={2} maxLength={1500} style={{ width: "100%" }} value={prior} onChange={(e) => setPrior(e.target.value)} placeholder={uid ? "None on record." : "Pick an employee to fill this in from their earlier warnings"} />
        <label htmlFor="improvement">Improvement expected, and by when</label>
        <textarea id="improvement" name="improvement" rows={3} required maxLength={2000} style={{ width: "100%" }} />
        <label htmlFor="consequences">Consequences if not corrected{type === "VERBAL" ? " (optional for a verbal warning)" : ""}</label>
        <textarea id="consequences" name="consequences" rows={2} required={type !== "VERBAL"} maxLength={1500} style={{ width: "100%" }} />
      </>)}
      <label htmlFor="actionTaken">{warn ? "Other action taken (if any)" : "Action taken (if any)"}</label>
      <textarea id="actionTaken" name="actionTaken" rows={3} maxLength={2000} style={{ width: "100%" }} />
      {!warn && (<>
        <label htmlFor="futureNotes">Notes for future reference</label>
        <textarea id="futureNotes" name="futureNotes" rows={3} maxLength={2000} style={{ width: "100%" }} />
      </>)}
      <p><button>{warn ? "Create warning (PDF to print and sign)" : "Create Note To File"}</button></p>
    </form>
  );
}
