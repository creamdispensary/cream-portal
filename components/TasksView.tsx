"use client";
import { useRef, useState, useTransition } from "react";
import { deleteTask, saveTask, setTaskDone } from "@/app/tasks/actions";
import Icon from "./Icon";
import AssigneePick from "./AssigneePick";
import { addDays, mondayOf } from "@/lib/time";
import { dueLabel, filterTasks, groupTasks, initials, monthDay, weekdayShort, weekDays, type TaskView } from "@/lib/tasksCore";

export type TaskRow = {
  id: string; title: string; notes: string; dueDate: string | null; dueTime: string | null;
  assigneeId: string; assigneeName: string; createdById: string; createdByName: string;
  done: boolean; showOnCalendar: boolean; inOutlook: boolean; syncError: string; canEdit: boolean;
};
type Manager = { id: string; name: string };

export default function TasksView({ tasks, managers, meId, today, outlookOn }: { tasks: TaskRow[]; managers: Manager[]; meId: string; today: string; outlookOn: boolean }) {
  const [view, setView] = useState<TaskView>("mine");
  const [week, setWeek] = useState(mondayOf(today));
  const [openTask, setOpenTask] = useState<TaskRow | null>(null);
  const [openKey, setOpenKey] = useState(0);
  const [err, setErr] = useState("");
  const [busy, startBusy] = useTransition();
  const dlg = useRef<HTMLDialogElement>(null);
  const [addIds, setAddIds] = useState<string[]>([meId]);
  const [editIds, setEditIds] = useState<string[]>([]);

  const shown = filterTasks(tasks, view, meId);
  const g = groupTasks(shown, today);
  const counts = { mine: filterTasks(tasks, "mine", meId).filter((t) => !t.done).length, assigned: filterTasks(tasks, "assigned", meId).filter((t) => !t.done).length, all: tasks.filter((t) => !t.done).length };

  const open = (t: TaskRow) => { setErr(""); setEditIds([t.assigneeId]); setOpenTask(t); setOpenKey((k) => k + 1); dlg.current?.showModal(); };
  const close = () => dlg.current?.close();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    startBusy(async () => { const r = await fn(); if (r.ok) { setErr(""); after?.(); } else setErr(r.error ?? "Something went wrong."); });

  const quickAdd = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    run(() => saveTask(fd), () => { form.reset(); setAddIds([meId]); });
  };
  const submitDialog = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    run(() => saveTask(fd), close);
  };

  const who = (t: TaskRow) => t.assigneeId !== meId ? <span className="tk-who" title={`Assigned to ${t.assigneeName}`}><span className="tk-av">{initials(t.assigneeName)}</span>{t.assigneeName.split(" ")[0]}</span>
    : t.createdById !== meId ? <span className="tk-who" title={`Assigned by ${t.createdByName}`}><span className="tk-av">{initials(t.createdByName)}</span>from {t.createdByName.split(" ")[0]}</span> : null;

  const row = (t: TaskRow) => (
    <div key={t.id} className={`tk-row${openTask?.id === t.id ? " sel" : ""}`}>
      <input type="checkbox" checked={t.done} disabled={!t.canEdit || busy} aria-label={`${t.done ? "Reopen" : "Complete"}: ${t.title}`} onChange={() => run(() => setTaskDone(t.id, !t.done))} />
      <button type="button" className={`tk-title${t.done ? " done" : ""}`} onClick={() => open(t)}>{t.title}</button>
      {t.syncError && <span className="tk-warn" title={t.syncError}>Outlook problem</span>}
      {who(t)}
      <span className={`tk-due${t.dueDate && t.dueDate < today && !t.done ? " late" : ""}`}>{dueLabel(t, today)}</span>
      {t.canEdit
        ? <button type="button" className="tk-trash" aria-label={`Delete task: ${t.title}`} disabled={busy} onClick={() => { if (window.confirm(`Delete "${t.title}"? This also removes it from Outlook.`)) run(() => deleteTask(t.id)); }}><Icon name="trash" size={18} /></button>
        : <span className="tk-trash" />}
    </div>
  );
  const group = (label: string, items: TaskRow[]) => items.length === 0 ? null : (
    <div className="tk-group" key={label}><div className="tk-group-h">{label} <span className="tk-count">{items.length}</span></div>{items.map(row)}</div>
  );

  const days = weekDays(week);
  const weekLabel = `${monthDay(days[0])} – ${monthDay(days[6])}`;
  const strip = (
    <section className="card tk-week">
      <div className="tk-week-bar">
        <div className="tk-week-nav">
          <button type="button" className="ghost" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><Icon name="left" size={18} /></button>
          <h2>{weekLabel}</h2>
          <button type="button" className="ghost" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><Icon name="right" size={18} /></button>
          <button type="button" className="ghost" onClick={() => setWeek(mondayOf(today))}>Today</button>
        </div>
        <div className="tk-filters">
          {(["mine", "assigned", "all"] as TaskView[]).map((v) => (
            <button key={v} type="button" className={view === v ? "on" : "ghost"} onClick={() => setView(v)}>{v === "mine" ? "My tasks" : v === "assigned" ? "I assigned" : "All managers"} {counts[v]}</button>
          ))}
        </div>
      </div>
      <div className="tk-days">
        {days.map((d) => {
          const items = shown.filter((t) => t.dueDate === d);
          return (
            <div key={d} className={`tk-day${d === today ? " today" : ""}`}>
              <div className="tk-day-h"><b>{Number(d.slice(8))}</b> {weekdayShort(d)}</div>
              {items.length === 0 ? <span className="muted tk-none">Nothing due</span> : items.map((t) => (
                <button key={t.id} type="button" className={`tk-chip${t.done ? " done" : ""}`} onClick={() => open(t)}>{t.title}{t.assigneeId !== meId ? ` · ${initials(t.assigneeName)}` : ""}</button>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );

  const d = openTask;
  const ro = d ? !d.canEdit : false;
  return (
    <>
      {strip}
      <section className="card">
        <h2><Icon name="list" size={22} />Tasks</h2>
        <form className="tk-add" onSubmit={quickAdd}>
          <label className="tk-f tk-f-title">Task
            <input name="title" placeholder="What needs to be done?" required maxLength={200} />
          </label>
          <div className="tk-f">
            <span className="tk-f-l">Assign to</span>
            <AssigneePick dropdown managers={managers} meId={meId} value={addIds} onChange={setAddIds} />
          </div>
          <label className="tk-f">Due date <span className="tk-opt">(optional)</span>
            <input name="dueDate" type="date" />
          </label>
          <input type="hidden" name="showOnCalendar" value="on" />
          <div className="tk-f tk-f-go">
            <span className="tk-f-l">&nbsp;</span>
            <button className="gold" disabled={busy}><Icon name="plus" size={18} />Add task</button>
          </div>
        </form>
        <p className="muted tk-hint">Tick more than one person to give each of them their own copy of the task.</p>
        {err && !d && <p className="flash error" role="alert">{err}</p>}
        {shown.length === 0 && <p className="muted">No tasks here yet.</p>}
        {group("Overdue", g.overdue)}
        {group("Today", g.today)}
        {group("This week", g.week)}
        {group("Later", g.later)}
        {group("Completed", g.done)}
      </section>

      <dialog ref={dlg} className="tc-dialog" onClose={() => setOpenTask(null)}>
        {d && (
          <form key={openKey} onSubmit={submitDialog} className="tk-form">
            <div className="tk-form-h">
              <h2>{ro ? "Task" : "Edit task"}</h2>
              <span className={`tk-sync${d.syncError ? " bad" : ""}`}>{!outlookOn ? "Outlook not connected" : d.syncError ? "Outlook problem" : d.inOutlook ? "In Outlook" : "Not in Outlook yet"}</span>
              <button type="button" className="ghost" aria-label="Close" onClick={close}><Icon name="x" size={18} /></button>
            </div>
            <input type="hidden" name="id" value={d.id} />
            <label>Task<input name="title" defaultValue={d.title} required maxLength={200} disabled={ro} /></label>
            <label>Notes<textarea name="notes" rows={2} defaultValue={d.notes} maxLength={2000} disabled={ro} /></label>
            <div className="tk-two">
              <label>Due date<input name="dueDate" type="date" defaultValue={d.dueDate ?? ""} disabled={ro} /></label>
              <label>Time (optional)<input name="dueTime" type="time" defaultValue={d.dueTime ?? ""} disabled={ro} /></label>
            </div>
            <div className="tk-f">
              <span className="tk-f-l">Assigned to</span>
              <AssigneePick managers={managers} meId={meId} value={editIds} onChange={setEditIds} disabled={ro} />
              {!ro && <span className="muted tk-hint">Tick more than one person to give each of them their own copy.</span>}
            </div>
            <label className="inline"><input type="checkbox" name="showOnCalendar" defaultChecked={d.showOnCalendar} disabled={ro} /> Show on their Outlook calendar</label>
            {d.syncError && <p className="flash error" role="alert">{d.syncError}</p>}
            {err && <p className="flash error" role="alert">{err}</p>}
            <p className="muted tk-by">Made by {d.createdByName}</p>
            <div className="tk-actions">
              {!ro && <button className="gold" disabled={busy}><Icon name="check" size={18} />Save changes</button>}
              {!ro && <button type="button" className="ghost" disabled={busy} onClick={() => run(() => setTaskDone(d.id, !d.done), close)}>{d.done ? "Reopen" : "Mark done"}</button>}
              {!ro && <button type="button" className="ghost" disabled={busy} onClick={() => { if (window.confirm(`Delete "${d.title}"? This also removes it from Outlook.`)) run(() => deleteTask(d.id), close); }}><Icon name="trash" size={18} />Delete</button>}
              {ro && <button type="button" className="ghost" onClick={close}>Close</button>}
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
