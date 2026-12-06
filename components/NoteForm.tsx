"use client";
import { useState } from "react";
import { createNoteToFile } from "@/app/manager/actions";

type U = { id: string; name: string; jobTitle: string; active: boolean };

/** The Note To File form. Picking an employee fills in their position. */
export default function NoteForm({ users, manager, today }: { users: U[]; manager: string; today: string }) {
  const [position, setPosition] = useState("");
  const pick = (id: string) => setPosition(users.find((u) => u.id === id)?.jobTitle ?? "");
  const active = users.filter((u) => u.active), former = users.filter((u) => !u.active);
  return (
    <form action={createNoteToFile}>
      <div className="grid2">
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
        <div><label htmlFor="noteDate">Date of note</label><input id="noteDate" name="noteDate" type="date" defaultValue={today} required /></div>
        <div><label htmlFor="managerName">Manager / supervisor</label><input id="managerName" name="managerName" defaultValue={manager} required /></div>
      </div>
      <label htmlFor="description">Description of incident</label>
      <textarea id="description" name="description" rows={5} required maxLength={4000} style={{ width: "100%" }} />
      <label htmlFor="actionTaken">Action taken (if any)</label>
      <textarea id="actionTaken" name="actionTaken" rows={3} maxLength={2000} style={{ width: "100%" }} />
      <label htmlFor="futureNotes">Notes for future reference</label>
      <textarea id="futureNotes" name="futureNotes" rows={3} maxLength={2000} style={{ width: "100%" }} />
      <p><button>Create Note To File</button></p>
    </form>
  );
}
