import { prisma } from "./db";
import { planCellOp } from "./cellops";
import { parseCellBody, type CellBody } from "./cellDraft";
import { matchUser } from "./match";
import { addDays, mondayOf } from "./time";

/** Post one edit to the main calendar (this is what Save runs for every staged edit). Returns an error message or null. */
export async function applyCellBody(raw: CellBody, meId: string): Promise<string | null> {
  const parsed = parseCellBody(raw);
  if (!parsed.ok) return parsed.error;
  const { body: b, op } = parsed;
  const { date, name, userId } = b;

  let payUserId: string | null = userId;
  if (b.op === "pto" && !payUserId) {
    payUserId = matchUser(await prisma.user.findMany({ where: { active: true } }), name)?.id ?? null;
    if (!payUserId) return `${name} isn't linked to an employee account, so PTO hours can't be applied to payroll. Set "Name on the schedule PDF" on their profile.`;
  }

  const dayRows = await prisma.scheduleShift.findMany({ where: { date } });
  const mine = dayRows.filter((r) => (userId && r.userId === userId) || r.nameOnSheet === name);
  let plan;
  try { plan = planCellOp(mine, op); } catch (e: any) { return e.message ?? "Couldn't make that change."; }

  const weekStart = mondayOf(date);
  const weekRows = await prisma.scheduleShift.findMany({ where: { date: { gte: weekStart, lte: addDays(weekStart, 6) } } });
  const known = weekRows.find((r) => (userId && r.userId === userId) || r.nameOnSheet === name);
  const col = known ? known.col : weekRows.reduce((m, r) => Math.max(m, r.col), -1) + 1;
  const jobTitle = known?.jobTitle ?? b.title;
  const upload =
    (await prisma.scheduleUpload.findFirst({ where: { weekStart } })) ??
    (await prisma.scheduleUpload.create({ data: { weekStart, filename: "Manual edit", uploadedById: meId } }));

  await prisma.$transaction([
    prisma.scheduleShift.deleteMany({ where: { id: { in: plan.deleteIds } } }),
    ...plan.create.map((r) => prisma.scheduleShift.create({ data: { ...r, uploadId: upload.id, date, userId, nameOnSheet: name, jobTitle, col } })),
  ]);

  // keep payroll in step: PTO hours for this slot are replaced, or removed if the cell no longer says PTO
  const uid = payUserId ?? userId ?? matchUser(await prisma.user.findMany({ where: { active: true } }), name)?.id ?? null;
  if (uid) {
    if (b.op === "pto") {
      await prisma.$transaction([
        prisma.sickLog.deleteMany({ where: { userId: uid, date, slot: b.slot } }),
        prisma.sickLog.create({ data: { userId: uid, date, slot: b.slot, kind: "PTO", hours: b.hours!, note: "Applied from schedule edit", markedById: meId } }),
      ]);
    } else if (["off", "clear", "note", "rest"].includes(b.op)) {
      await prisma.sickLog.deleteMany({ where: { userId: uid, date, kind: "PTO", ...(b.op === "rest" ? {} : { slot: b.slot }) } });
    }
  }
  return null;
}
