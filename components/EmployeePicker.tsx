"use client";

/** A checkbox dropdown of employees. Nobody ticked = no limit (everyone sees the event). */
export default function EmployeePicker({ staff, value, onChange, noneText, someText, clearText }: { staff: { id: string; name: string }[]; value: string[]; onChange: (ids: string[]) => void; noneText?: string; someText?: (n: number) => string; clearText?: string }) {
  const n = value.length;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <details className="emp-pick">
      <summary>{n === 0 ? (noneText ?? "Everyone can see this event") : someText ? someText(n) : `Only managers and ${n} selected employee${n === 1 ? "" : "s"}`}</summary>
      <div className="emp-pick-list">
        <div className="emp-pick-tools">
          <button type="button" className="ghost" onClick={() => onChange(staff.map((s) => s.id))}>Select all</button>
          <button type="button" className="ghost" onClick={() => onChange([])}>{clearText ?? "Clear (show to everyone)"}</button>
        </div>
        {staff.map((s) => (
          <label key={s.id} className="inline"><input type="checkbox" checked={value.includes(s.id)} onChange={() => toggle(s.id)} /> {s.name}</label>
        ))}
      </div>
    </details>
  );
}
