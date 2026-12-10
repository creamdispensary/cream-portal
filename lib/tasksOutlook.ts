import { prisma } from "./db";
import { graphConfigured, graphToken } from "./mailer";
import { getStatus, setStatus } from "./monitor";
import { graphEventBody, graphTaskBody, TASK_LIST_NAME } from "./tasksCore";

/**
 * Keeps a task in step with the assignee's Outlook: a Microsoft To Do task in the list "CREAM Tasks" and,
 * if "Show on calendar" is on, a calendar entry on the due date. Needs the Microsoft Graph variables plus the
 * application permissions Tasks.ReadWrite.All and Calendars.ReadWrite. Nothing here ever blocks a save:
 * failures are written to the task's syncError and shown on the page.
 */
const G = "https://graph.microsoft.com/v1.0";

async function g(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const token = await graphToken();
  const res = await fetch(`${G}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: 'outlook.timezone="America/New_York"' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, json };
}

const friendly = (status: number, json: any): string => {
  if (status === 401 || status === 403) return "Microsoft refused access. Ask the Microsoft 365 admin to add the application permissions Tasks.ReadWrite.All and Calendars.ReadWrite and grant consent.";
  if (status === 404) return "That mailbox was not found in Microsoft 365.";
  return `Microsoft error ${status}${json?.error?.message ? `: ${String(json.error.message).slice(0, 120)}` : ""}`;
};

async function ensureList(mailbox: string): Promise<string> {
  const key = `todo.list.${mailbox}`;
  const cached = await getStatus(key);
  if (cached) return cached;
  const list = await g("GET", `/users/${encodeURIComponent(mailbox)}/todo/lists`);
  if (list.status !== 200) throw new Error(friendly(list.status, list.json));
  let id: string | undefined = (list.json?.value ?? []).find((l: any) => l.displayName === TASK_LIST_NAME)?.id;
  if (!id) {
    const made = await g("POST", `/users/${encodeURIComponent(mailbox)}/todo/lists`, { displayName: TASK_LIST_NAME });
    if (made.status !== 201) throw new Error(friendly(made.status, made.json));
    id = made.json.id as string;
  }
  await setStatus(key, id!);
  return id!;
}

async function dropCopies(mailbox: string, taskId: string | null, eventId: string | null) {
  const mb = encodeURIComponent(mailbox);
  if (taskId) { try { const list = await ensureList(mailbox); await g("DELETE", `/users/${mb}/todo/lists/${list}/tasks/${taskId}`); } catch { /* already gone */ } }
  if (eventId) { try { await g("DELETE", `/users/${mb}/events/${eventId}`); } catch { /* already gone */ } }
}

/** Push one task to Outlook. Never throws. */
export async function syncTask(id: string): Promise<void> {
  if (!graphConfigured()) return;
  const t = await prisma.task.findUnique({ where: { id } });
  if (!t) return;
  try {
    const who = await prisma.user.findUnique({ where: { id: t.assigneeId }, select: { email: true, active: true } });
    if (!who) throw new Error("The person this is assigned to no longer exists.");
    const mailbox = who.email;
    let taskId = t.outlookTaskId, eventId = t.outlookEventId;
    if (t.outlookMailbox && t.outlookMailbox !== mailbox) { // reassigned: remove the copies from the old person's Outlook
      await dropCopies(t.outlookMailbox, taskId, eventId);
      taskId = null; eventId = null;
    }
    const mb = encodeURIComponent(mailbox);
    const list = await ensureList(mailbox);

    const tb = graphTaskBody(t);
    if (taskId) {
      const r = await g("PATCH", `/users/${mb}/todo/lists/${list}/tasks/${taskId}`, tb);
      if (r.status === 404) taskId = null; // deleted in Outlook: put it back
      else if (r.status !== 200) throw new Error(friendly(r.status, r.json));
    }
    if (!taskId) {
      const r = await g("POST", `/users/${mb}/todo/lists/${list}/tasks`, tb);
      if (r.status !== 201) throw new Error(friendly(r.status, r.json));
      taskId = r.json.id as string;
    }

    const eb = graphEventBody(t);
    if (eb) {
      if (eventId) {
        const r = await g("PATCH", `/users/${mb}/events/${eventId}`, eb);
        if (r.status === 404) eventId = null;
        else if (r.status !== 200) throw new Error(friendly(r.status, r.json));
      }
      if (!eventId) {
        const r = await g("POST", `/users/${mb}/events`, eb);
        if (r.status !== 201) throw new Error(friendly(r.status, r.json));
        eventId = r.json.id as string;
      }
    } else if (eventId) {
      await g("DELETE", `/users/${mb}/events/${eventId}`);
      eventId = null;
    }
    await prisma.task.update({ where: { id }, data: { outlookTaskId: taskId, outlookEventId: eventId, outlookMailbox: mailbox, syncError: "", syncedAt: new Date() } });
  } catch (e) {
    await prisma.task.update({ where: { id }, data: { syncError: (e instanceof Error ? e.message : "Outlook sync failed").slice(0, 300) } }).catch(() => {});
  }
}

/** Remove a deleted task's Outlook copies. Never throws. */
export async function removeFromOutlook(t: { outlookMailbox: string | null; outlookTaskId: string | null; outlookEventId: string | null }): Promise<void> {
  if (!graphConfigured() || !t.outlookMailbox) return;
  await dropCopies(t.outlookMailbox, t.outlookTaskId, t.outlookEventId).catch(() => {});
}

/** If someone ticked a task off in Outlook, mark it done here. Also retries tasks whose last push failed. */
export async function pullCompletions(limit = 60): Promise<{ checked: number; completed: number; retried: number }> {
  if (!graphConfigured()) return { checked: 0, completed: 0, retried: 0 };
  const open = await prisma.task.findMany({ where: { done: false, outlookTaskId: { not: null } }, orderBy: { syncedAt: "asc" }, take: limit });
  let completed = 0, checked = 0;
  for (const t of open) {
    if (!t.outlookMailbox || !t.outlookTaskId) continue;
    checked++;
    try {
      const list = await ensureList(t.outlookMailbox);
      const r = await g("GET", `/users/${encodeURIComponent(t.outlookMailbox)}/todo/lists/${list}/tasks/${t.outlookTaskId}?$select=status`);
      if (r.status === 200 && r.json?.status === "completed") {
        await prisma.task.update({ where: { id: t.id }, data: { done: true, doneAt: new Date() } });
        await syncTask(t.id); // takes it off the calendar
        completed++;
      }
    } catch { /* try again next time */ }
  }
  const failed = await prisma.task.findMany({ where: { syncError: { not: "" }, done: false }, take: 20 });
  for (const t of failed) await syncTask(t.id);
  await setStatus("tasks.pulled", new Date().toISOString());
  return { checked, completed, retried: failed.length };
}

export async function maybePull(minMinutes = 3): Promise<void> {
  if (!graphConfigured()) return;
  const last = await getStatus("tasks.pulled");
  if (last && Date.now() - new Date(last).getTime() < minMinutes * 60_000) return;
  await setStatus("tasks.pulled", new Date().toISOString()); // set first so parallel page loads don't all pull
  await pullCompletions(25).catch(() => {});
}
