"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isAdmin, isManager, requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { notify } from "@/lib/notify";
import { canEditTask, dueLabel, parseAssigneeIds, parseTaskInput, planAssignees } from "@/lib/tasksCore";
import { pullCompletions, removeFromOutlook, syncTask } from "@/lib/tasksOutlook";
import { todayNY } from "@/lib/time";

export type TaskResult = { ok: true } | { ok: false; error: string };

async function managerIds(): Promise<Set<string>> {
  const m = await prisma.user.findMany({ where: { active: true, role: { in: ["MANAGER", "ADMIN"] } }, select: { id: true } });
  return new Set(m.map((u: { id: string }) => u.id));
}

/** Create (no id) or change (id) a task. Ticking several people gives each of them their own copy. */
export async function saveTask(formData: FormData): Promise<TaskResult> {
  const me = await requireManager();
  const id = String(formData.get("id") ?? "");
  const mgrs = await managerIds();
  const who = parseAssigneeIds(formData.getAll("assigneeIds"), mgrs);
  if (!who.ok) return who;
  const p = parseTaskInput({ ...Object.fromEntries(formData), assigneeId: who.ids[0] }, mgrs);
  if (!p.ok) return p;
  const v = p.value;
  const touched: string[] = [];
  const tell = (assigneeId: string) =>
    assigneeId !== me.id ? notify(assigneeId, `New task from ${me.name}`, `${v.title} (${dueLabel(v, todayNY())})`).catch(() => {}) : Promise.resolve();

  let old = null as Awaited<ReturnType<typeof prisma.task.findUnique>>;
  if (id) {
    old = await prisma.task.findUnique({ where: { id } });
    if (!old) return { ok: false, error: "That task no longer exists." };
    if (!canEditTask(old, { id: me.id, admin: isAdmin(me) })) return { ok: false, error: "Only the person who made the task, the person it is assigned to, or an Admin can change it." };
  }
  const plan = planAssignees(who.ids, old ? old.assigneeId : null);
  if (old && plan.updateTo) {
    await prisma.task.update({ where: { id: old.id }, data: { ...v, assigneeId: plan.updateTo } });
    touched.push(old.id);
    if (old.assigneeId !== plan.updateTo) await tell(plan.updateTo);
  }
  for (const assigneeId of plan.createFor) {
    const t = await prisma.task.create({ data: { ...v, assigneeId, createdById: me.id } });
    touched.push(t.id);
    await tell(assigneeId);
  }
  for (const t of touched) await syncTask(t);
  revalidatePath("/tasks");
  return { ok: true };
}

export async function setTaskDone(id: string, done: boolean): Promise<TaskResult> {
  const me = await requireManager();
  const t = await prisma.task.findUnique({ where: { id } });
  if (!t) return { ok: false, error: "That task no longer exists." };
  if (!canEditTask(t, { id: me.id, admin: isAdmin(me) })) return { ok: false, error: "You can only change tasks you made or that are assigned to you." };
  await prisma.task.update({ where: { id }, data: { done, doneAt: done ? new Date() : null } });
  await syncTask(id);
  revalidatePath("/tasks");
  return { ok: true };
}

export async function deleteTask(id: string): Promise<TaskResult> {
  const me = await requireManager();
  const t = await prisma.task.findUnique({ where: { id } });
  if (!t) return { ok: true };
  if (!canEditTask(t, { id: me.id, admin: isAdmin(me) })) return { ok: false, error: "You can only delete tasks you made or that are assigned to you." };
  await removeFromOutlook(t);
  await prisma.task.delete({ where: { id } });
  revalidatePath("/tasks");
  return { ok: true };
}

/** "Sync now": pull anything ticked off in Outlook and retry tasks that failed to reach Outlook. */
export async function syncNow() {
  const me = await requireManager();
  if (!isManager(me)) return;
  const r = await pullCompletions(100);
  revalidatePath("/tasks");
  const msg = r.checked === 0 && r.retried === 0 ? "Everything is up to date." : `Checked ${r.checked} task${r.checked === 1 ? "" : "s"} in Outlook${r.completed ? `; ${r.completed} ticked off there` : ""}${r.retried ? `; retried ${r.retried}` : ""}.`;
  redirect(`/tasks?ok=${encodeURIComponent(msg)}`);
}
