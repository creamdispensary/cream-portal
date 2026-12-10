"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isAdmin, isManager, requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { notify } from "@/lib/notify";
import { canEditTask, dueLabel, parseTaskInput } from "@/lib/tasksCore";
import { pullCompletions, removeFromOutlook, syncTask } from "@/lib/tasksOutlook";
import { todayNY } from "@/lib/time";

export type TaskResult = { ok: true } | { ok: false; error: string };

async function managerIds(): Promise<Set<string>> {
  const m = await prisma.user.findMany({ where: { active: true, role: { in: ["MANAGER", "ADMIN"] } }, select: { id: true } });
  return new Set(m.map((u: { id: string }) => u.id));
}

/** Create (no id) or change (id) a task. */
export async function saveTask(formData: FormData): Promise<TaskResult> {
  const me = await requireManager();
  const id = String(formData.get("id") ?? "");
  const p = parseTaskInput(Object.fromEntries(formData), await managerIds());
  if (!p.ok) return p;
  const v = p.value;
  let taskId = id;
  let assigneeChanged = true;
  if (id) {
    const old = await prisma.task.findUnique({ where: { id } });
    if (!old) return { ok: false, error: "That task no longer exists." };
    if (!canEditTask(old, { id: me.id, admin: isAdmin(me) })) return { ok: false, error: "Only the person who made the task, the person it is assigned to, or an Admin can change it." };
    assigneeChanged = old.assigneeId !== v.assigneeId;
    await prisma.task.update({ where: { id }, data: v });
  } else {
    const t = await prisma.task.create({ data: { ...v, createdById: me.id } });
    taskId = t.id;
  }
  if (assigneeChanged && v.assigneeId !== me.id) {
    await notify(v.assigneeId, `New task from ${me.name}`, `${v.title} (${dueLabel(v, todayNY())})`).catch(() => {});
  }
  await syncTask(taskId);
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
