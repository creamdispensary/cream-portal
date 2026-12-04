"use client";
import { useRef, useState } from "react";
import { submitTimeOff } from "@/app/actions";
import Icon from "./Icon";

type Code = "OPEN" | "MID" | "CLOSE";
type Day = { date: string; shifts: Code[]; usePto: boolean; note: string };
const ALL: Code[] = ["OPEN", "MID", "CLOSE"];
const NAMES: Record<Code, string> = { OPEN: "Opening", MID: "Mid-day", CLOSE: "Closing" };
const ACK =
  "By signing, I understand that this is a request for time off and that approval is subject to company policy and management's discretion. I also acknowledge that submitting this request does not guarantee approval.";

export default function TimeOffForm({ today, minDate, ptoEnabled }: { today: string; minDate: string; ptoEnabled: boolean }) {
  const [days, setDays] = useState<Day[]>([]);
  const [pick, setPick] = useState("");
  const [twoWeeks, setTwoWeeks] = useState(false);
  const [reason, setReason] = useState("");
  const [signature, setSignature] = useState("");
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  void today;

  const addDay = () => {
    if (!pick || days.some((d) => d.date === pick)) return;
    // a new day defaults to the whole day off; untick to narrow it down
    setDays([...days, { date: pick, shifts: [...ALL], usePto: false, note: "" } as Day].sort((a, b) => a.date.localeCompare(b.date)));
    setPick("");
  };
  const upd = (i: number, p: Partial<Day>) => setDays(days.map((d, j) => (j === i ? { ...d, ...p } : d)));
  const toggle = (i: number, c: Code) => {
    const cur = days[i].shifts;
    upd(i, { shifts: cur.includes(c) ? cur.filter((x) => x !== c) : ALL.filter((x) => x === c || cur.includes(x)) });
  };

  const openAck = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (days.length === 0) return setError("Pick at least one day off.");
    if (days.some((d) => d.shifts.length === 0)) return setError("Choose Full day or at least one shift for every day.");
    if (reason.trim().length < 3) return setError("Additional Information (the reason) is required.");
    dlg.current?.showModal();
  };

  const submit = async () => {
    setBusy(true);
    const r = await submitTimeOff({
      twoWeeks,
      reason,
      signature,
      days: days.map((d) => ({ date: d.date, shift: d.shifts.length === 3 ? "FULL" : d.shifts.join(","), usePto: ptoEnabled ? d.usePto : false, note: d.note })),
    });
    setBusy(false);
    dlg.current?.close();
    if (!r.ok) return setError(r.error ?? "Something went wrong.");
    setDone(true);
    setDays([]); setReason(""); setSignature(""); setAgree(false); setTwoWeeks(false);
  };

  return (
    <form onSubmit={openAck}>
      {done && <div className="msg ok">Request sent! A manager will review it, and you'll get an email with their answer.</div>}
      {error && <div className="msg error">{error}</div>}
      <label htmlFor="pickday">Day(s) you want off</label>
      <div className="row">
        <input id="pickday" type="date" min={minDate} value={pick} onChange={(e) => setPick(e.target.value)} />
        <button type="button" className="ghost" onClick={addDay} disabled={!pick}><Icon name="plus" size={18} />Add day</button>
      </div>
      {days.length > 0 && (
        <table style={{ marginTop: ".6rem" }}>
          <thead><tr><th>Day</th><th>Shift(s) off</th>{ptoEnabled && <th>Use PTO?</th>}<th>Note (optional)</th><th></th></tr></thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={d.date}>
                <td>{new Date(d.date + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })}</td>
                <td>
                  <label className="inline" style={{ marginRight: ".8rem" }}>
                    <input type="checkbox" checked={d.shifts.length === 3} onChange={(e) => upd(i, { shifts: e.target.checked ? [...ALL] : [] })} /> <strong>Full day</strong>
                  </label>
                  {ALL.map((c) => (
                    <label key={c} className="inline" style={{ marginRight: ".8rem" }}>
                      <input type="checkbox" checked={d.shifts.includes(c)} onChange={() => toggle(i, c)} /> {NAMES[c]}
                    </label>
                  ))}
                </td>
                {ptoEnabled && (
                  <td>
                    <label className="inline"><input type="radio" name={`pto-${d.date}`} checked={d.usePto} onChange={() => upd(i, { usePto: true })} /> Yes</label>{" "}
                    <label className="inline"><input type="radio" name={`pto-${d.date}`} checked={!d.usePto} onChange={() => upd(i, { usePto: false })} /> No</label>
                  </td>
                )}
                <td><input value={d.note} maxLength={500} onChange={(e) => upd(i, { note: e.target.value })} style={{ width: "100%" }} aria-label={`Note for ${d.date}`} /></td>
                <td><button type="button" className="ghost" onClick={() => setDays(days.filter((_, j) => j !== i))}><Icon name="x" size={16} />Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p><label className="inline"><input type="checkbox" checked={twoWeeks} onChange={(e) => setTwoWeeks(e.target.checked)} /> Is this request being submitted at least 2 weeks in advance?</label></p>
      <label htmlFor="reason">Additional Information (reason) *</label>
      <textarea id="reason" required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
      <p><button type="submit"><Icon name="send" size={18} />Continue</button></p>

      <dialog ref={dlg}>
        <h3 style={{ marginTop: 0 }}>Acknowledgement</h3>
        <p>{ACK}</p>
        <label htmlFor="sig">Type your full name to sign</label>
        <input id="sig" value={signature} onChange={(e) => setSignature(e.target.value)} style={{ width: "100%" }} autoComplete="off" />
        <p><label className="inline"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read and agree to the above.</label></p>
        <div className="row">
          <button type="button" disabled={busy || !agree || signature.trim().length < 2} onClick={submit}><Icon name="check" size={18} />{busy ? "Sending…" : "Sign & send"}</button>
          <button type="button" className="ghost" onClick={() => dlg.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </form>
  );
}
