import Flash from "@/components/Flash";
import Icon from "@/components/Icon";
import TasksView, { type TaskRow } from "@/components/TasksView";
import { isAdmin, requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { graphConfigured } from "@/lib/mailer";
import { canEditTask } from "@/lib/tasksCore";
import { maybePull } from "@/lib/tasksOutlook";
import { fmtDateTime, todayNY } from "@/lib/time";
import { syncNow } from "./actions";

export const dynamic = "force-dynamic";

export default async function Tasks({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const me = await requireManager();
  await maybePull();
  const since = new Date(Date.now() - 21 * 86400_000);
  const [rows, people] = await Promise.all([
    prisma.task.findMany({ where: { OR: [{ done: false }, { doneAt: { gte: since } }] }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }], take: 600 }),
    prisma.user.findMany({ select: { id: true, name: true, role: true, active: true } }),
  ]);
  const name = new Map<string, string>(people.map((u: { id: string; name: string }) => [u.id, u.name] as [string, string]));
  const managers = people.filter((u: { active: boolean; role: string }) => u.active && (u.role === "MANAGER" || u.role === "ADMIN")).map((u: { id: string; name: string }) => ({ id: u.id, name: u.name })).sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
  const admin = isAdmin(me);
  const tasks: TaskRow[] = rows.map((t: any) => ({
    id: t.id, title: t.title, notes: t.notes, dueDate: t.dueDate, dueTime: t.dueTime,
    assigneeId: t.assigneeId, assigneeName: name.get(t.assigneeId) ?? "Former manager", createdById: t.createdById, createdByName: name.get(t.createdById) ?? "Former manager",
    done: t.done, showOnCalendar: t.showOnCalendar, inOutlook: Boolean(t.outlookTaskId), syncError: t.syncError, canEdit: canEditTask(t, { id: me.id, admin }),
  }));
  const on = graphConfigured();
  const lastSync = rows.reduce((m: Date | null, t: any) => (t.syncedAt && (!m || t.syncedAt > m) ? t.syncedAt : m), null as Date | null);
  return (
    <>
      <div className="tk-top">
        <h1>Tasks</h1>
        <div className="tk-top-r">
          <span className={`tk-pill${on ? "" : " off"}`}><Icon name="sync" size={16} />{on ? `Synced with Outlook${lastSync ? ` · ${fmtDateTime(lastSync)}` : ""}` : "Outlook is not connected yet"}</span>
          {on && <form action={syncNow}><button className="ghost"><Icon name="sync" size={16} />Sync now</button></form>}
        </div>
      </div>
      <p className="muted">Your to-do list. Assign a task to another manager and it lands in their list and their Outlook.</p>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <TasksView tasks={tasks} managers={managers} meId={me.id} today={todayNY()} outlookOn={on} />
    </>
  );
}
