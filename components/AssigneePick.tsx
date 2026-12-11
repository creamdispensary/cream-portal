"use client";

type Manager = { id: string; name: string };

/** Tick one or more managers. `dropdown` is the compact version for the quick-add bar; `list` shows every box (edit popup). */
export default function AssigneePick({ managers, meId, value, onChange, disabled, dropdown }: { managers: Manager[]; meId: string; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean; dropdown?: boolean }) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const name = (m: Manager) => (m.id === meId ? `${m.name} (me)` : m.name);
  const boxes = (
    <div className={dropdown ? "emp-pick-list" : "tk-checks"}>
      {managers.map((m) => (
        <label key={m.id} className="inline">
          <input type="checkbox" name="assigneeIds" value={m.id} checked={value.includes(m.id)} disabled={disabled} onChange={() => toggle(m.id)} /> {name(m)}
        </label>
      ))}
    </div>
  );
  if (!dropdown) return boxes;
  const picked = managers.filter((m) => value.includes(m.id));
  const summary = picked.length === 0 ? "Pick who" : picked.length === 1 ? (picked[0].id === meId ? "Me" : picked[0].name) : `${picked.length} people`;
  return (
    <details className="emp-pick tk-pick">
      <summary>{summary}</summary>
      {boxes}
    </details>
  );
}
