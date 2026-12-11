import { addDays, isValidDate, mondayOf } from "./time";

/** Pure rules for manager tasks (no database, no Outlook), so they can be tested. */
export type TaskLite = {
  id: string; title: string; notes: string; dueDate: string | null; dueTime: string | null;
  assigneeId: string; createdById: string; done: boolean; showOnCalendar: boolean;
};

export const MAX_TITLE = 200;
export const MAX_NOTES = 2000;
export const TASK_LIST_NAME = "CREAM Tasks";

const hhmm = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function parseTaskInput(raw: Record<string, unknown>, managerIds: Set<string>):
  { ok: true; value: { title: string; notes: string; dueDate: string | null; dueTime: string | null; assigneeId: string; showOnCalendar: boolean } } | { ok: false; error: string } {
  const title = String(raw.title ?? "").trim();
  if (!title) return { ok: false, error: "Give the task a name." };
  if (title.length > MAX_TITLE) return { ok: false, error: `Keep the task name under ${MAX_TITLE} characters.` };
  const notes = String(raw.notes ?? "").replace(/\r\n/g, "\n").trim();
  if (notes.length > MAX_NOTES) return { ok: false, error: `Keep the notes under ${MAX_NOTES} characters.` };
  const d = String(raw.dueDate ?? "").trim();
  const t = String(raw.dueTime ?? "").trim();
  if (d && !isValidDate(d)) return { ok: false, error: "That due date is not valid." };
  if (t && !hhmm(t)) return { ok: false, error: "That time is not valid." };
  if (t && !d) return { ok: false, error: "Pick a due date to go with the time." };
  const assigneeId = String(raw.assigneeId ?? "");
  if (!managerIds.has(assigneeId)) return { ok: false, error: "Tasks can only be assigned to an active manager." };
  const show = raw.showOnCalendar;
  return { ok: true, value: { title, notes, dueDate: d || null, dueTime: t || null, assigneeId, showOnCalendar: show === true || show === "on" || show === "1" || show === "true" } };
}

/** Everyone ticked in the "Assign to" boxes: at least one, all active managers, no repeats. */
export function parseAssigneeIds(raw: unknown[], managerIds: Set<string>): { ok: true; ids: string[] } | { ok: false; error: string } {
  const ids = [...new Set(raw.map((x) => String(x ?? "").trim()).filter(Boolean))];
  if (ids.length === 0) return { ok: false, error: "Tick at least one person to assign this task to." };
  if (ids.some((i) => !managerIds.has(i))) return { ok: false, error: "Tasks can only be assigned to an active manager." };
  return { ok: true, ids };
}

/**
 * Each person gets their own copy of a task (so each can finish theirs and it lands in their own Outlook).
 * New task: one copy per person. Editing: the task being edited stays with its person if they are still ticked,
 * otherwise it moves to the first person ticked; every other person ticked gets a new copy.
 */
export function planAssignees(ids: string[], originalAssigneeId: string | null): { updateTo: string | null; createFor: string[] } {
  if (originalAssigneeId === null) return { updateTo: null, createFor: ids };
  if (ids.includes(originalAssigneeId)) return { updateTo: originalAssigneeId, createFor: ids.filter((i) => i !== originalAssigneeId) };
  return { updateTo: ids[0], createFor: ids.slice(1) };
}

/** The creator, the person it is assigned to, and the admin may change or delete a task. */
export const canEditTask = (t: Pick<TaskLite, "createdById" | "assigneeId">, me: { id: string; admin: boolean }) =>
  me.admin || t.createdById === me.id || t.assigneeId === me.id;

export type TaskView = "mine" | "assigned" | "all";
export function filterTasks<T extends TaskLite>(tasks: T[], view: TaskView, meId: string): T[] {
  if (view === "mine") return tasks.filter((t) => t.assigneeId === meId);
  if (view === "assigned") return tasks.filter((t) => t.createdById === meId && t.assigneeId !== meId);
  return tasks;
}

const byDue = (a: TaskLite, b: TaskLite) =>
  (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || (a.dueTime ?? "").localeCompare(b.dueTime ?? "") || a.title.localeCompare(b.title);

export function groupTasks<T extends TaskLite>(tasks: T[], today: string) {
  const weekEnd = addDays(mondayOf(today), 6);
  const open = tasks.filter((t) => !t.done).sort(byDue);
  return {
    overdue: open.filter((t) => t.dueDate && t.dueDate < today),
    today: open.filter((t) => t.dueDate === today),
    week: open.filter((t) => t.dueDate && t.dueDate > today && t.dueDate <= weekEnd),
    later: open.filter((t) => !t.dueDate || t.dueDate > weekEnd),
    done: tasks.filter((t) => t.done).sort((a, b) => byDue(b, a)),
  };
}

export const weekDays = (monday: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const weekdayShort = (d: string) => WD[new Date(`${d}T12:00:00Z`).getUTCDay()];
export const monthDay = (d: string) => `${MO[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

export function fmt12(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

export function dueLabel(t: Pick<TaskLite, "dueDate" | "dueTime">, today: string): string {
  if (!t.dueDate) return "No date";
  const day = t.dueDate === today ? "Today" : t.dueDate === addDays(today, 1) ? "Tomorrow" : `${weekdayShort(t.dueDate)}, ${monthDay(t.dueDate)}`;
  return t.dueTime ? `${day} · ${fmt12(t.dueTime)}` : day;
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");

/* ---------- what is sent to Microsoft Graph ---------- */
const TZ = "America/New_York";

/** Microsoft To Do task. (To Do keeps only the date of a due date; the time rides on the reminder.) */
export function graphTaskBody(t: Pick<TaskLite, "title" | "notes" | "dueDate" | "dueTime" | "done">) {
  const body: Record<string, unknown> = {
    title: t.title,
    body: { content: t.notes, contentType: "text" },
    status: t.done ? "completed" : "notStarted",
    isReminderOn: false,
  };
  if (t.dueDate) {
    body.dueDateTime = { dateTime: `${t.dueDate}T00:00:00`, timeZone: TZ };
    if (t.dueTime && !t.done) { body.isReminderOn = true; body.reminderDateTime = { dateTime: `${t.dueDate}T${t.dueTime}:00`, timeZone: TZ }; }
  } else {
    body.dueDateTime = null;
  }
  return body;
}

/** Calendar entry for a task: all-day when there is no time, otherwise 30 minutes at the due time. Null = should not be on the calendar. */
export function graphEventBody(t: Pick<TaskLite, "title" | "notes" | "dueDate" | "dueTime" | "done" | "showOnCalendar">) {
  if (!t.showOnCalendar || t.done || !t.dueDate) return null;
  const common = { subject: `Task: ${t.title}`, body: { contentType: "text", content: t.notes }, showAs: "free", isReminderOn: false };
  if (!t.dueTime) return { ...common, isAllDay: true, start: { dateTime: `${t.dueDate}T00:00:00`, timeZone: TZ }, end: { dateTime: `${addDays(t.dueDate, 1)}T00:00:00`, timeZone: TZ } };
  const [h, m] = t.dueTime.split(":").map(Number);
  const endMin = h * 60 + m + 30;
  const endDate = endMin >= 1440 ? addDays(t.dueDate, 1) : t.dueDate;
  const e = endMin % 1440;
  const end = `${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}`;
  return { ...common, isAllDay: false, start: { dateTime: `${t.dueDate}T${t.dueTime}:00`, timeZone: TZ }, end: { dateTime: `${endDate}T${end}:00`, timeZone: TZ } };
}
