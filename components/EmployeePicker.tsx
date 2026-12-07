"use client";

/** A checkbox dropdown of employees. Nobody ticked = no limit (everyone sees the event). */
export default function EmployeePicker({ staff, value, onChange }: { staff: { id: string; name: string }[]; value: string[]; onChange: (ids: string[]) => void }) {
  const n = value.length;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <details className="emp-pick">
      <summary>{n === 0 ? "Everyone can see this event" : `Only managers and ${n} selected employee${n === 1 ? "" : "s"}`}</summary>
      <div className="emp-pick-list">
        <div className="emp-pick-tools">
          <button type="button" className="ghost" onClick={() => onChange(staff.map((s) => s.id))}>Select all</button>
          <button type="button" className="ghost" onClick={() => onChange([])}>Clear (show to everyone)</button>
        </div>
        {staff.map((s) => (
          <label key={s.id} className="inline"><input type="checkbox" checked={value.includes(s.id)} onChange={() => toggle(s.id)} /> {s.name}</label>
        ))}
      </div>
    </details>
  );
}
