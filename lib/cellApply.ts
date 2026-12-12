import { prisma } from "./db";
import { planCellOp } from "./cellops";
import { markHours, parseCellBody, type CellBody } from "./cellDraft";
import { SLOT_NAMES, shiftHours } from "./cellops";
import { matchUser } from "./match";
import { addDays, mondayOf } from "./time";

/** Post one edit to the main calendar (this is what Save runs for every staged edit). Returns an error message or null. */
export async function applyCellBody(raw: CellBody, meId: string): Promise<string | null> {
  const parsed = parseCellBody(raw);
  if (!parsed.ok) return parsed.error;
  const { body: b, op } = parsed;
  const { date, name, userId } = b;

  let payUserId: string | null = userId;
  if ((b.op === "pto" || b.op === "sick" || b.op === "noshow") && !payUserId) {
    payUserId = matchUser(await prisma.user.findMany({ where: { active: true } }), name)?.id ?? null;
    if (!payUserId) return `${name} isn't linked to an employee account, so ${b.op === "pto" ? "PTO" : b.op === "sick" ? "sick" : "no show"} hours can't be applied to payroll. Set "Name on the schedule PDF" on their profile.`;
  }

  const dayRows = await prisma.scheduleShift.findMany({ where: { date } });
  const mine = dayRows.filter((r) => (userId && r.userId === userId) || r.nameOnSheet === name);
  let plan;
  try { plan = planCellOp(mine, op); } catch (e: any) { return e.message ?? "Couldn't make that change."; }

  const weekStart = mondayOf(date);
  const weekRows = await prisma.scheduleShift.findMany({ where: { date: { gte: weekStart, lte: addDays(weekStart, 6) } } });
  const known = weekRows.find((r) => (userId && r.userId === userId) || r.nameOnSheet === name);
  const col = known ? known.col : weekRows.reduce((m, r) => Math.max(m, r.col), -1) + 1;
  const jobTitle = mine.find((r) => r.jobTitle)?.jobTitle || b.title || known?.jobTitle || ""; // that day's role first, so a hybrid employee keeps the role the schedule gave them
  const upload =
    (await prisma.scheduleUpload.findFirst({ where: { weekStart } })) ??
    (await prisma.scheduleUpload.create({ data: { weekStart, filename: "Manual edit", uploadedById: meId } }));

  await prisma.$transaction([
    prisma.scheduleShift.deleteMany({ where: { id: { in: plan.deleteIds } } }),
    ...plan.create.map((r) => prisma.scheduleShift.create({ data: { ...r, uploadId: upload.id, date, userId, nameOnSheet: name, jobTitle, col } })),
  ]);

  // keep payroll in step with what the cell now says
  const uid = payUserId ?? userId ?? matchUser(await prisma.user.findMany({ where: { active: true } }), name)?.id ?? null;
  if (!uid) return null;
  const slots = "slot" in op && op.slot !== "ALL" ? [op.slot] : [...SLOT_NAMES];
  if (op.op === "sick" || op.op === "noshow") {
    // sick pays the hours that person was scheduled for that day; a no show is recorded at 0 hours
    const hrs = markHours(mine.filter((r) => !["TIME_OFF", "PTO", "UNAVAILABLE"].includes(r.label)), op);
    await prisma.$transaction([
      prisma.sickLog.deleteMany({ where: { userId: uid, date, slot: { in: ["", ...hrs.map((h) => h.slot)] } } }), // one mark per shift
      ...hrs.map((h) => prisma.sickLog.create({ data: { userId: uid, date, slot: h.slot, kind: op.op === "sick" ? "SICK" : "NO_SHOW", hours: h.hours, note: "Marked from the schedule", markedById: meId } })),
    ]);
  } else if (op.op === "unmark") {
    await prisma.sickLog.deleteMany({ where: { userId: uid, date, ...(op.slot === "ALL" ? {} : { slot: { in: [op.slot, ""] } }) } });
  } else if (op.op === "shift") {
    // the shift's length changed, so keep any sick pay for it in step
    const h = shiftHours(op.start, op.end <= op.start ? op.end + 1440 : op.end);
    if (h !== null) await prisma.sickLog.updateMany({ where: { userId: uid, date, slot: op.slot, kind: "SICK" }, data: { hours: h } });
  } else {
    // PTO / time off / note / clear / day off replace the cell, so any older mark on it (sick, no show, PTO) is removed
    await prisma.sickLog.deleteMany({ where: { userId: uid, date, ...(op.op === "rest" ? {} : { slot: { in: [...slots, ""] } }) } });
    if (b.op === "pto") await prisma.sickLog.create({ data: { userId: uid, date, slot: b.slot, kind: "PTO", hours: b.hours!, note: "Applied from schedule edit", markedById: meId } });
  }
  return null;
}
