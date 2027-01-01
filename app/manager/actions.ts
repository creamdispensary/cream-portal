"use server";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAdmin, requireAdmin, requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { clearAvatar } from "@/lib/avatars";
import { parsePostAt, splitAudience, validateMessage } from "@/lib/messagesCore";
import { DEVICE_COOKIE, gateSettings, newDevice, requestContext, setGateOn, setStoreIps } from "@/lib/clockGate";
import { cookies } from "next/headers";
import { notify } from "@/lib/notify";
import { randomUUID } from "crypto";
import { appendJournal, purgeEntryFromJournal } from "@/lib/journal";
import { guarded } from "@/lib/safeWrite";
import { decideSwap } from "@/lib/swaps";
import { validateManualNote, warningLabel } from "@/lib/noteToFileCore";
import { saveManualNoteToDrive } from "@/lib/notesToFile";
import { trashEmployeeNote } from "@/lib/drive";
import { driveConfigured } from "@/lib/driveCore";
import { syncAll, syncOne } from "@/lib/hrFolders";
import { runBackup, tick } from "@/lib/monitor";
import { raiseAlert } from "@/lib/sentinel";
import { esc, sendMail } from "@/lib/mailer";
import { emailNote, mailRequesterAndManagers } from "@/lib/timeOffMail";
import { DEFAULT_JC_ZIPS, DEFAULT_PAYROLL_SETTINGS } from "@/lib/payroll";
import { parseContact } from "@/lib/contact";
import { savePayrollSettings } from "@/lib/settings";
import { describeShifts } from "@/lib/shifts";
import { planSimulation, SIM_NOTE } from "@/lib/simulate";
import { addDays, fmtDateLong, fmtDateTime, isValidDate, mondayOf, nyLocalToUtc, toNYDate, todayNY } from "@/lib/time";

const back = (path: string, kind: "error" | "ok", msg: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);

/** Only allow redirects back into this site. */
const safeReturn = (v: FormDataEntryValue | null) => { const x = String(v ?? ""); return x.startsWith("/") && !x.startsWith("//") ? x : "/manager/time-off"; };

const safeReturnTo = (v: FormDataEntryValue | null, fallback: string) => { const x = String(v ?? ""); return x.startsWith("/") && !x.startsWith("//") ? x : fallback; };

const dollarsToCents = (s: string) => Math.round(Number(s.replace(/[$,]/g, "")) * 100);

/* ---------- employees (admin only) ---------- */
const userSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().toLowerCase().email(),
  scheduleName: z.string().trim().optional(),
  jobTitle: z.string().trim().default(""),
  role: z.enum(["EMPLOYEE", "MANAGER", "ADMIN"]),
  employmentType: z.enum(["FULL_TIME", "PART_TIME"]).default("FULL_TIME"),
  payType: z.enum(["HOURLY", "SALARY"]),
  pay: z.string().refine((s) => Number.isFinite(dollarsToCents(s)) && dollarsToCents(s) >= 0, "Pay rate must be a number."),
});

export async function saveUser(formData: FormData) {
  const me = await requireManager();
  const admin = isAdmin(me);
  const id = String(formData.get("id") ?? "");
  const input: Record<string, FormDataEntryValue> = Object.fromEntries(formData);
  if (!admin) { input.pay = "0"; input.role = "EMPLOYEE"; } // placeholders; real values are kept below
  const p = userSchema.safeParse(input);
  if (!p.success) back("/settings/users", "error", p.error.issues[0].message);
  const d = p.data!;
  const existing = id ? await prisma.user.findUnique({ where: { id } }) : null;
  if (id && !existing) back("/settings/users", "error", "That employee no longer exists.");
  if (!admin && existing?.role === "ADMIN") back("/settings/users", "error", "Only an admin can edit an admin account.");
  const password = String(formData.get("password") ?? "");
  const contact = parseContact(formData);
  if (!contact.ok) back("/settings/users", "error", contact.error);
  const data = {
    ...contact.value!,
    name: d.name,
    email: d.email,
    scheduleName: d.scheduleName || null,
    jobTitle: d.jobTitle,
    employmentType: d.employmentType,
    payType: d.payType,
    canEditEvents: formData.get("canEditEvents") === "on",
    // pay, access level, PTO and active status are admin-only; managers leave them as they are
    role: admin ? d.role : existing?.role ?? "EMPLOYEE",
    payRateCents: admin ? dollarsToCents(d.pay) : existing?.payRateCents ?? 0,
    ptoEnabled: admin ? formData.get("ptoEnabled") === "on" : existing?.ptoEnabled ?? false,
    active: admin ? formData.get("active") === "on" : existing?.active ?? true,
  };
  try {
    if (id) {
      if (password && password.length < 8) back("/settings/users", "error", "Password must be at least 8 characters.");
      await prisma.user.update({ where: { id }, data: { ...data, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) } });
      if (existing!.active && !data.active) await clearAvatar(id); // deactivated: the picture goes back to the pool
    } else {
      if (password.length < 8) back("/settings/users", "error", "Set a temporary password of at least 8 characters.");
      await prisma.user.create({ data: { ...data, passwordHash: await bcrypt.hash(password, 10) } });
    }
  } catch (e: any) {
    if (e?.code === "P2002") back("/settings/users", "error", "That email is already in use.");
    throw e;
  }
  revalidatePath("/settings/users");
  // Drive: a new active employee gets a folder; a rename or a change of Active status updates the folder. Drive trouble never blocks the save.
  let driveNote = "";
  if (!existing && data.active) driveNote = (await syncOne(d.name, true)).message;
  else if (existing && (existing.name !== d.name || existing.active !== data.active)) driveNote = (await syncOne(d.name, data.active, { oldName: existing.name, create: data.active })).message;
  back("/settings/users", "ok", `Saved ${d.name}.${driveNote ? ` ${driveNote}` : ""}`);
}

/** Terminate an employee: they can no longer sign in, their history stays for payroll, and their Drive folder moves to "Employees - Terminated". */
export async function terminateUser(formData: FormData) {
  const me = await requireManager();
  const id = String(formData.get("id") ?? "");
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) back("/settings/users", "error", "That employee no longer exists.");
  const u = user!;
  if (u.id === me.id) back("/settings/users", "error", "You can't terminate your own account.");
  if (u.role === "ADMIN" && !isAdmin(me)) back("/settings/users", "error", "Only an admin can terminate an admin account.");
  if (u.role === "ADMIN" && u.active && (await prisma.user.count({ where: { role: "ADMIN", active: true } })) <= 1) back("/settings/users", "error", "That's the only active admin, so it can't be terminated.");
  if (!u.active) back("/settings/users", "error", `${u.name} is already terminated.`);
  await prisma.user.update({ where: { id }, data: { active: false } });
  await clearAvatar(id); // the picture goes back to the pool
  revalidatePath("/settings/users");
  const drive = await syncOne(u.name, false, { create: false });
  back("/settings/users", drive.ok ? "ok" : "error", `${u.name} was terminated and can no longer sign in. Their hours and pay history are kept for payroll reports. ${drive.message}`);
}

/** Repair button: make every employee's Drive folder match their status. */
export async function syncDriveFolders() {
  await requireManager();
  const r = await syncAll();
  back("/settings/users", r.ok ? "ok" : "error", r.message);
}

/* ---------- time-off decisions (admin only) ---------- */
export async function decideRequest(formData: FormData) {
  const admin = await requireAdmin();
  const returnTo = safeReturn(formData.get("returnTo"));
  const id = String(formData.get("id"));
  const decision = String(formData.get("decision"));
  const comments = String(formData.get("comments") ?? "").trim();
  const signature = String(formData.get("signature") ?? "").trim();
  const received = String(formData.get("dateReceived") ?? "");
  if (decision !== "APPROVED" && decision !== "DENIED") back(returnTo, "error", "Choose Approved or Denied.");
  if (signature.length < 2) back(returnTo, "error", "Sign the decision by typing your name.");
  if (!isValidDate(received)) back(returnTo, "error", "Enter the date received.");

  const req = await prisma.timeOffRequest.findUnique({ where: { id }, include: { user: true, days: { orderBy: { date: "asc" } } } });
  if (!req || req.status !== "PENDING" || req.cancelStatus === "PENDING") back(returnTo, "error", "That request was already decided or has a cancellation waiting.");
  const r = req!;
  await prisma.timeOffRequest.update({
    where: { id },
    data: { status: decision, decidedById: admin.id, decidedByName: admin.name, decidedAt: new Date(), managerSignature: signature, managerComments: comments, dateReceived: received },
  });

  const approved = decision === "APPROVED";
  const rows = r.days.map((d) => `<tr><td>${esc(fmtDateLong(d.date))}</td><td>${esc(describeShifts(d.shift))}</td><td>${r.user.ptoEnabled ? (d.usePto ? "Yes" : "No") : "-"}</td><td>${esc(d.note || "-")}</td></tr>`).join("");
  const html = `
    <p>The time-off request from <strong>${esc(r.user.name)}</strong> has been <strong>${approved ? "APPROVED" : "DENIED"}</strong>.</p>
    <table cellpadding="6" border="1" style="border-collapse:collapse"><tr><th>Day</th><th>Shift</th><th>Use PTO?</th><th>Note</th></tr>${rows}</table>
    <p><strong>Reason:</strong> ${esc(r.reason)}<br>
    <strong>Submitted 2+ weeks in advance:</strong> ${r.twoWeeksAdvance ? "Yes" : "No"}<br>
    <strong>Submitted:</strong> ${esc(fmtDateTime(r.submittedAt))}<br>
    <strong>Employee signature:</strong> ${esc(r.employeeSignature)} (${esc(fmtDateTime(r.signedAt))})</p>
    <hr>
    <p><strong>Decision:</strong> ${approved ? "Approved" : "Denied"}<br>
    <strong>Date received:</strong> ${esc(fmtDateLong(received))}<br>
    <strong>Manager:</strong> ${esc(admin.name)} &mdash; signed: ${esc(signature)}<br>
    <strong>Manager comments:</strong> ${esc(comments || "None")}</p>
    <p style="color:#666;font-size:12px">By signing, the employee acknowledged this is a request for time off and that approval is subject to company policy and management's discretion.</p>`;
  await notify(r.userId, `Time-off request ${approved ? "approved" : "denied"}`, `Your request for ${r.days.map((d) => fmtDateLong(d.date)).join(", ")} was ${approved ? "approved" : "denied"} by ${admin.name}.${comments ? ` Comments: ${comments}` : ""}`);
  const mailStatus = await mailRequesterAndManagers(r.user.email, `Time-off request ${approved ? "APPROVED" : "DENIED"}: ${r.user.name}`, html);

  revalidatePath("/manager/time-off");
  revalidatePath("/manager");
  revalidatePath("/");
  back(returnTo, "ok", `${approved ? "Approved" : "Denied"} ${r.user.name}'s request. ${emailNote(mailStatus)}`);
}

export async function decideCancel(formData: FormData) {
  const admin = await requireAdmin();
  const returnTo = safeReturn(formData.get("returnTo"));
  const id = String(formData.get("id"));
  const decision = String(formData.get("decision"));
  const comments = String(formData.get("comments") ?? "").trim();
  if (decision !== "APPROVED" && decision !== "DENIED") back(returnTo, "error", "Choose Approve or Deny.");
  const req = await prisma.timeOffRequest.findUnique({ where: { id }, include: { user: true, days: { orderBy: { date: "asc" } } } });
  if (!req || req.cancelStatus !== "PENDING") back(returnTo, "error", "That cancellation was already handled.");
  const r = req!;
  const approved = decision === "APPROVED";
  await prisma.timeOffRequest.update({
    where: { id },
    data: approved
      ? { status: "CANCELLED", cancelStatus: "APPROVED", cancelComments: comments, decidedById: admin.id, decidedByName: admin.name, decidedAt: new Date() }
      : { cancelStatus: "DENIED", cancelComments: comments },
  });
  const list = r.days.map((d) => `<li>${esc(fmtDateLong(d.date))} &middot; ${esc(describeShifts(d.shift))}</li>`).join("");
  const html = `<p>The request from <strong>${esc(r.user.name)}</strong> to cancel this time off was <strong>${approved ? "APPROVED. The time off is cancelled and you are back on the schedule" : "DENIED. Your original request stands"}</strong>.</p>
    <ul>${list}</ul><p><strong>Manager:</strong> ${esc(admin.name)}<br><strong>Comments:</strong> ${esc(comments || "None")}</p>`;
  await notify(r.userId, `Cancellation ${approved ? "approved" : "denied"}`, approved ? `Your time off for ${r.days.map((d) => fmtDateLong(d.date)).join(", ")} was cancelled. You are back on the schedule.` : `Your request to cancel your time off was denied. The original request stands.${comments ? ` Comments: ${comments}` : ""}`);
  const cancelMail = await mailRequesterAndManagers(r.user.email, `Cancellation ${approved ? "APPROVED" : "DENIED"}: ${r.user.name}`, html);
  revalidatePath("/manager/time-off");
  revalidatePath("/manager");
  revalidatePath("/");
  back(returnTo, "ok", `${approved ? "Cancelled" : "Kept"} ${r.user.name}'s time off. ${emailNote(cancelMail)}`);
}

/** A manager cancels an already-decided (approved) request that is still in the future. */
export async function cancelDecided(formData: FormData) {
  const admin = await requireAdmin();
  const returnTo = safeReturn(formData.get("returnTo"));
  const id = String(formData.get("id"));
  const req = await prisma.timeOffRequest.findUnique({ where: { id }, include: { user: true, days: { orderBy: { date: "asc" } } } });
  if (!req || req.status !== "APPROVED") back(returnTo, "error", "Only approved requests can be cancelled.");
  const r = req!;
  const today = todayNY();
  if (!r.days.some((d) => d.date >= today)) back(returnTo, "error", "That time off is already in the past.");
  await prisma.timeOffRequest.update({ where: { id }, data: { status: "CANCELLED", cancelStatus: "", decidedById: admin.id, decidedByName: admin.name, decidedAt: new Date(), cancelComments: "Cancelled by manager" } });
  const dates = r.days.map((d) => fmtDateLong(d.date)).join(", ");
  await notify(r.userId, "Time off cancelled", `${admin.name} cancelled your approved time off (${dates}). You are back on the schedule for those days.`);
  const list = r.days.map((d) => `<li>${esc(fmtDateLong(d.date))} &middot; ${esc(describeShifts(d.shift))}</li>`).join("");
  const html = `<p>The previously approved time off for <strong>${esc(r.user.name)}</strong> was <strong>CANCELLED</strong> by ${esc(admin.name)}. ${esc(r.user.name)} is back on the schedule for these days:</p><ul>${list}</ul>`;
  const cdMail = await mailRequesterAndManagers(r.user.email, `Approved time off CANCELLED: ${r.user.name}`, html);
  revalidatePath("/manager/time-off");
  revalidatePath("/");
  back(returnTo, "ok", `Cancelled ${r.user.name}'s time off. ${emailNote(cdMail)}`);
}

/* ---------- time cards (either manager tier) ---------- */
const parseLocal = (s: string): Date | null => {
  const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/);
  return m && isValidDate(m[1]) ? nyLocalToUtc(m[1], Number(m[2]), Number(m[3])) : null;
};

export async function saveTimeEntry(formData: FormData) {
  const mgr = await requireManager();
  const id = String(formData.get("id") ?? "");
  const userId = String(formData.get("userId") ?? "");
  const returnTo = String(formData.get("returnTo") ?? "/manager/timecards");
  const cin = parseLocal(String(formData.get("clockIn") ?? ""));
  const outRaw = String(formData.get("clockOut") ?? "");
  const cout = outRaw ? parseLocal(outRaw) : null;
  if (!cin) back(returnTo, "error", "Enter a valid clock-in time.");
  if (outRaw && !cout) back(returnTo, "error", "Enter a valid clock-out time.");
  if (cout && cout <= cin!) back(returnTo, "error", "Clock-out must be after clock-in.");
  const note = String(formData.get("note") ?? "").trim();
  if (!id && !userId) back(returnTo, "error", "Pick an employee.");
  const saved = await guarded(
    { event: "TIME_CARD", userId: userId || undefined, at: cin!, data: { id, by: mgr.name, clockIn: cin!.toISOString(), clockOut: cout?.toISOString() ?? null } },
    () => id
      ? prisma.timeEntry.update({ where: { id }, data: { clockIn: cin!, clockOut: cout, note, editedById: mgr.id, editedAt: new Date(), ...(cout ? {} : { alertSent: false }) } })
      : prisma.timeEntry.create({ data: { userId, clockIn: cin!, clockOut: cout, note: note || "Added by manager", editedById: mgr.id, editedAt: new Date() } }),
    async (e) => Boolean(await prisma.timeEntry.findUnique({ where: { id: e.id } })),
  );
  if (!saved.ok) back(returnTo, "error", "The time card could not be saved. Owners were alerted automatically. Please try again in a minute.");
  revalidatePath("/manager/timecards");
  back(returnTo, "ok", "Time card saved.");
}

/** Admin only: deletes a whole time entry, and its records in the punch journal. */
export async function deleteTimeEntry(formData: FormData) {
  const admin = await requireAdmin();
  const returnTo = String(formData.get("returnTo") ?? "/manager/timecards");
  const e = await prisma.timeEntry.findUnique({ where: { id: String(formData.get("id") ?? "") }, include: { user: true } });
  if (!e) return back(returnTo, "error", "That time entry was already deleted.");
  await prisma.timeEntry.delete({ where: { id: e.id } });
  let logLines = 0;
  try {
    logLines = await purgeEntryFromJournal(e.id);
    // the only trace kept is who deleted an entry for whom and when (no punch times)
    await appendJournal({ ts: new Date().toISOString(), opId: randomUUID(), event: "TIME_ENTRY_DELETED", status: "ok", userId: e.userId, data: { by: admin.name, employee: e.user.name } });
  } catch { /* the entry is deleted either way */ }
  revalidatePath("/manager/timecards"); revalidatePath("/manager"); revalidatePath("/");
  back(returnTo, "ok", `Time entry for ${e.user.name} deleted${logLines ? ` (and ${logLines} log record${logLines === 1 ? "" : "s"})` : ""}.`);
}

export async function markSick(formData: FormData) {
  const mgr = await requireManager();
  const userId = String(formData.get("userId") ?? "");
  const date = String(formData.get("date") ?? "");
  const hours = Number(formData.get("hours"));
  const note = String(formData.get("note") ?? "").trim();
  if (!userId || !isValidDate(date) || !(hours > 0 && hours <= 24)) back("/manager/timecards", "error", "Pick an employee, a date, and hours between 0 and 24.");
  await prisma.sickLog.create({ data: { userId, date, hours, note, markedById: mgr.id } });
  revalidatePath("/manager/timecards");
  back("/manager/timecards", "ok", "Marked sick.");
}

export async function deleteSick(formData: FormData) {
  await requireManager();
  await prisma.sickLog.delete({ where: { id: String(formData.get("id")) } });
  revalidatePath("/manager/timecards");
  back("/manager/timecards", "ok", "Sick entry removed.");
}

/* ---------- testing tools: simulated clock-ins ---------- */
export async function simulateWeek(formData: FormData) {
  await requireManager();
  const returnTo = "/manager/timecards";
  const weekStart = String(formData.get("weekStart") ?? "");
  if (!isValidDate(weekStart) || mondayOf(weekStart) !== weekStart) back(returnTo, "error", "Pick a Monday.");
  const upload = await prisma.scheduleUpload.findFirst({ where: { weekStart }, orderBy: { createdAt: "desc" }, include: { shifts: true } });
  if (!upload) back(returnTo, "error", `No schedule is posted for the week of ${fmtDateLong(weekStart)}. Upload it under Scheduling first.`);
  const [users, marks] = await Promise.all([
    prisma.user.findMany({ where: { active: true } }),
    prisma.sickLog.findMany({ where: { date: { gte: weekStart, lte: addDays(weekStart, 6) } } }),
  ]);
  const day = String(formData.get("day") ?? "");
  const shifts = day && day >= weekStart && day <= addDays(weekStart, 6) ? upload!.shifts.filter((x: { date: string }) => x.date === day) : upload!.shifts;
  const plan = planSimulation(shifts, users, marks, weekStart);
  // replace any earlier simulation for this week, so running it twice never doubles hours
  const [from, to] = day ? [nyLocalToUtc(day), nyLocalToUtc(addDays(day, 1))] : [nyLocalToUtc(weekStart), nyLocalToUtc(addDays(weekStart, 7))];
  await prisma.$transaction([
    prisma.timeEntry.deleteMany({ where: { note: SIM_NOTE, clockIn: { gte: from, lt: to } } }),
    prisma.timeEntry.createMany({ data: plan.entries.map((e) => ({ userId: e.userId, clockIn: e.clockIn, clockOut: e.clockOut, note: SIM_NOTE })) }),
  ]);
  revalidatePath("/manager/timecards");
  const skipped = plan.skippedNames.length ? ` Skipped (no linked account): ${plan.skippedNames.join(", ")}.` : "";
  back(`/manager/timecards?start=${weekStart}&end=${addDays(weekStart, 6)}`, "ok", `Simulated ${plan.entries.length} shifts for ${day ? fmtDateLong(day) : `the week of ${fmtDateLong(weekStart)}`}.${skipped}`);
}

export async function clearSimulated() {
  await requireManager();
  const r = await prisma.timeEntry.deleteMany({ where: { note: SIM_NOTE } });
  revalidatePath("/manager/timecards");
  back("/manager/timecards", "ok", `Removed ${r.count} simulated time entries.`);
}

/* ---------- payroll settings (admin only) ---------- */
export async function savePayroll(formData: FormData) {
  await requireAdmin();
  const num = (k: string, d: number) => {
    const v = Number(formData.get(k));
    return Number.isFinite(v) && v >= 0 ? v : d;
  };
  const pct = (k: keyof typeof DEFAULT_PAYROLL_SETTINGS) => num(k, DEFAULT_PAYROLL_SETTINGS[k] as number * 100) / 100;
  await savePayrollSettings({
    overtimeEnabled: formData.get("overtimeEnabled") === "on",
    otMultiplier: num("otMultiplier", 1.5),
    sickPaid: formData.get("sickPaid") === "on",
    ssRate: pct("ssRate"),
    ssWageBase: num("ssWageBase", DEFAULT_PAYROLL_SETTINGS.ssWageBase),
    medicareRate: pct("medicareRate"),
    futaRate: pct("futaRate"),
    futaWageBase: num("futaWageBase", 7000),
    njSuiRate: pct("njSuiRate"),
    njSuiWageBase: num("njSuiWageBase", 44800),
    njTdiRate: pct("njTdiRate"),
    njTdiWageBase: num("njTdiWageBase", 44800),
    workersCompRate: pct("workersCompRate"),
    otherRate: pct("otherRate"),
    jcPayrollRate: pct("jcPayrollRate"),
    jcZips: (String(formData.get("jcZips") ?? "").match(/\d{5}/g) ?? DEFAULT_JC_ZIPS.match(/\d{5}/g)!).join(", "),
  });
  back("/manager/settings", "ok", "Payroll settings saved.");
}

export const todayKey = () => toNYDate(new Date());

/* ---------- posted schedule edits (either manager tier) ---------- */
const hm = (s: string) => {
  const m = s.match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export async function saveShift(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const date = String(formData.get("date") ?? "");
  const returnTo = `/manager/schedule?date=${date}`;
  if (!isValidDate(date)) back("/manager/schedule", "error", "Bad date.");
  const slot = String(formData.get("slot"));
  if (!["OPEN", "SHIFT2", "CLOSE"].includes(slot)) back(returnTo, "error", "Pick Open, Shift 2, or Close.");
  const start = hm(String(formData.get("start") ?? ""));
  const end = hm(String(formData.get("end") ?? ""));
  const label = String(formData.get("label") ?? "").trim().slice(0, 100);
  if ((start === null) !== (end === null)) back(returnTo, "error", "Enter both a start and an end time, or neither (use the note).");
  if (start === null && !label) back(returnTo, "error", "Enter times or a note.");
  const userId = String(formData.get("userId") ?? "");
  const u = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
  const typedName = String(formData.get("name") ?? "").trim();
  const nameOnSheet = u ? u.scheduleName || u.name : typedName;
  if (!nameOnSheet) back(returnTo, "error", "Pick an employee.");
  const data = { date, slot, startMin: start, endMin: end === null ? null : end <= (start ?? 0) ? end + 1440 : end, label: start === null ? label : "", userId: u?.id ?? null, nameOnSheet, jobTitle: u?.jobTitle ?? "" };
  if (id) await prisma.scheduleShift.update({ where: { id }, data });
  else {
    const wk = mondayOf(date);
    const up = (await prisma.scheduleUpload.findFirst({ where: { weekStart: wk } })) ?? (await prisma.scheduleUpload.create({ data: { weekStart: wk, filename: "Manual edit", uploadedById: (await requireManager()).id } }));
    await prisma.scheduleShift.create({ data: { ...data, uploadId: up.id } });
  }
  revalidatePath("/manager/schedule");
  back(returnTo, "ok", "Shift saved.");
}

export async function deleteShift(formData: FormData) {
  await requireAdmin();
  const date = String(formData.get("date") ?? "");
  await prisma.scheduleShift.delete({ where: { id: String(formData.get("id")) } });
  revalidatePath("/manager/schedule");
  back(`/manager/schedule?date=${date}`, "ok", "Removed.");
}

/* ---------- system health (admin only) ---------- */
export async function sendTestAlert() {
  const admin = await requireAdmin();
  const r = await raiseAlert({ key: `test-${Date.now()}`, title: "Test alert from the CREAM portal", detail: `Sent by ${admin.name}. If you can read this, alerts reach you.`, severity: "info", repeatMin: 0 });
  back("/settings/health", r.delivered.length ? "ok" : "error", r.delivered.length ? `Test alert delivered by: ${r.delivered.join(", ")}.` : "The test alert was NOT delivered by any channel. Set up phone push (NTFY_TOPIC) or Microsoft email.");
}

/** Sends a real email to the signed-in admin (and Cc all managers) so Microsoft email can be proven working. */
export async function sendTestEmail() {
  const admin = await requireAdmin();
  const status = await mailRequesterAndManagers(
    admin.email,
    "Test email from the CREAM portal",
    `<p>This is a test sent by <strong>${esc(admin.name)}</strong>. If you can read it, time-off emails will reach you: the person asking gets one, and every manager gets a copy.</p>`,
  );
  back("/settings/health", status === "SENT" ? "ok" : "error", status === "SENT" ? `Test email sent to ${admin.email} and the other managers.` : emailNote(status));
}

export async function backupNow() {
  await requireAdmin();
  try {
    const b = await runBackup();
    back("/settings/health", "ok", `Backup saved: ${b.file.split("/").pop()} (${Math.round(b.bytes / 1024)} KB)${(await import("@/lib/driveCore")).driveConfigured() ? " and copied to Google Drive" : ""}.`);
  } catch (e) {
    if (e instanceof Error && e.message === "NEXT_REDIRECT") throw e;
    if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
    back("/settings/health", "error", `Backup failed: ${e instanceof Error ? e.message : e}`);
  }
}

export async function excelNow() {
  await requireAdmin();
  try {
    const { runExcel } = await import("@/lib/monitor");
    const b = await runExcel();
    const { driveConfigured } = await import("@/lib/driveCore");
    if (driveConfigured()) { const m = await import("@/lib/monitor"); await m.runDrive(); }
    back("/settings/health", "ok", `Excel saved: ${b.file.split("/").pop()} (${Math.round(b.bytes / 1024)} KB)${(await import("@/lib/driveCore")).driveConfigured() ? " and copied to Google Drive" : ""}.`);
  } catch (e) {
    if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
    back("/settings/health", "error", `Excel save failed: ${e instanceof Error ? e.message : e}`);
  }
}

export async function runChecksNow() {
  await requireAdmin();
  const ok = await tick();
  back("/settings/health", ok ? "ok" : "error", ok ? "All checks passed." : "A check failed. Alerts were sent; see the list below.");
}

/* ---------- shift swaps (any manager or admin can decide) ---------- */
export async function decideSwapAction(formData: FormData) {
  const me = await requireManager();
  const approve = String(formData.get("answer")) === "approve";
  const r = await decideSwap({ id: me.id, name: me.name }, String(formData.get("id") ?? ""), approve, String(formData.get("comment") ?? ""));
  revalidatePath("/"); revalidatePath("/manager/swaps"); revalidatePath("/manager/schedule");
  back(safeReturnTo(formData.get("returnTo"), "/manager/swaps"), r.ok ? "ok" : "error", r.ok ? r.message : r.error);
}

/* ---------- manager-written Notes To File ---------- */
export async function createNoteToFile(formData: FormData) {
  const me = await requireManager();
  const user = await prisma.user.findUnique({ where: { id: String(formData.get("userId") ?? "") } });
  if (!user) back("/manager/notes", "error", "Pick an employee.");
  const v = validateManualNote({ ...Object.fromEntries(formData), employeeName: user!.name }, todayNY());
  if (!v.ok) return back("/manager/notes", "error", v.error);
  const row = await prisma.noteToFile.create({ data: { ...v.value, userId: user!.id, createdById: me.id, createdByName: me.name } });
  const r = await saveManualNoteToDrive(row.id);
  revalidatePath("/manager/notes");
  back("/manager/notes", r.ok ? "ok" : "error", `${warningLabel(v.value.warningType) || "Note To File"} created for ${user!.name}. ${r.message}${v.value.warningType ? " Open the PDF to print it for signing, then upload the signed copy." : ""}`);
}

/** Deletes a note: its PDF goes to Google Drive's Trash (recoverable there for 30 days), then the note leaves the portal's list. */
export async function deleteNoteToFile(formData: FormData) {
  await requireManager();
  const n = await prisma.noteToFile.findUnique({ where: { id: String(formData.get("id") ?? "") } });
  if (!n) return back("/manager/notes", "error", "That note was already deleted.");
  let drive = "";
  if (n.driveStatus === "SAVED" && n.driveFile && driveConfigured()) {
    try {
      const r = await trashEmployeeNote(n.employeeName, n.driveFile.split("/").pop() ?? "");
      drive = r === "trashed" ? " Its PDF was moved to the Google Drive Trash." : " The PDF was no longer in Google Drive.";
    } catch (e) {
      // keep the note so the delete can be tried again, rather than leaving an orphaned PDF in Drive
      return back("/manager/notes", "error", `Not deleted: Google Drive could not remove the PDF (${(e instanceof Error ? e.message : String(e)).slice(0, 120)}). Try again in a minute.`);
    }
  }
  if (n.signedFile && driveConfigured()) {
    try { await trashEmployeeNote(n.employeeName, n.signedFile.split("/").pop() ?? ""); drive += " Its signed copy was moved to the Trash too."; } catch { /* the PDF is already handled; a stray scan can be removed in Files */ }
  }
  await prisma.noteToFile.delete({ where: { id: n.id } });
  revalidatePath("/manager/notes");
  back("/manager/notes", "ok", `Note To File for ${n.employeeName} (incident ${n.incidentDate}) deleted.${drive}`);
}

export async function retryManualNote(formData: FormData) {
  await requireManager();
  const r = await saveManualNoteToDrive(String(formData.get("id") ?? ""));
  revalidatePath("/manager/notes");
  back("/manager/notes", r.ok ? "ok" : "error", r.message);
}

/* ---------- clock-in location (Admin only) ---------- */
const LOC = "/settings/clock-location";

/** Use the connection this admin is on right now as the store's, and (optionally) switch the rule on. */
export async function addStoreConnection(formData: FormData) {
  await requireAdmin();
  const { ip } = await requestContext();
  if (!ip) return back(LOC, "error", "Could not read this connection's address. Try again from the store computer.");
  const s = await gateSettings();
  await setStoreIps([...new Set([...s.storeIps, ip])]);
  if (formData.get("turnOn") === "1") await setGateOn(true);
  revalidatePath(LOC); revalidatePath("/");
  back(LOC, "ok", `Added this connection (${ip.replace(/^v6:/, "")}) as a store connection.${formData.get("turnOn") === "1" ? " Clocking in and out is now limited to the store." : ""}`);
}

export async function removeStoreConnection(formData: FormData) {
  await requireAdmin();
  const ip = String(formData.get("ip") ?? "");
  const s = await gateSettings();
  await setStoreIps(s.storeIps.filter((x) => x !== ip));
  revalidatePath(LOC);
  back(LOC, "ok", "Removed that store connection.");
}

/** The master switch. Off = anyone can clock in from anywhere (the way back if something is wrong). */
export async function setClockGate(formData: FormData) {
  await requireAdmin();
  const on = String(formData.get("on")) === "1";
  if (on) {
    const s = await gateSettings();
    const devices = await prisma.clockDevice.count();
    if (s.storeIps.length === 0 && devices === 0) return back(LOC, "error", "Add a store connection or authorize a store device first, otherwise nobody could clock in.");
  }
  await setGateOn(on);
  revalidatePath(LOC); revalidatePath("/");
  back(LOC, "ok", on ? "Clocking in and out is now limited to the store." : "Clock-in limit switched OFF. Staff can clock in and out from anywhere again.");
}

export async function authorizeDevice(formData: FormData) {
  const admin = await requireAdmin();
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  if (!name) return back(LOC, "error", "Give this device a name, such as \"Front counter computer\".");
  const token = await newDevice(name, admin.name);
  cookies().set(DEVICE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 730 });
  revalidatePath(LOC);
  back(LOC, "ok", `This device (${name}) can now clock in and out.`);
}

export async function revokeDevice(formData: FormData) {
  await requireAdmin();
  await prisma.clockDevice.deleteMany({ where: { id: String(formData.get("id") ?? "") } });
  revalidatePath(LOC);
  back(LOC, "ok", "That device can no longer clock in or out by itself.");
}

/* ---------- banner messages (any manager) ---------- */
export async function postMessage(formData: FormData) {
  const me = await requireManager();
  const everyone = await prisma.user.findMany({ where: { active: true }, select: { id: true } });
  const v = validateMessage(formData.get("body"), splitAudience(String(formData.get("audience") ?? "")), new Set(everyone.map((u: { id: string }) => u.id)));
  if (!v.ok) return back("/messages", "error", v.error);
  const when = parsePostAt(formData.get("when"), formData.get("postDate"), formData.get("postTime"));
  if (!when.ok) return back("/messages", "error", when.error);
  await prisma.message.create({ data: { body: v.body, audience: v.audience, authorId: me.id, authorName: me.name, postAt: when.postAt } });
  revalidatePath("/");
  revalidatePath("/messages");
  return back("/messages", "ok", when.postAt ? `Scheduled for ${fmtDateTime(when.postAt)}. It will appear on their dashboards then, and stays until you take it down.` : "Posted. It now shows at the top of their dashboards until you take it down.");
}

/** Scheduled (not yet live) messages: post it right now. */
export async function postScheduledNow(formData: FormData) {
  await requireManager();
  const id = String(formData.get("id") ?? "");
  await prisma.message.updateMany({ where: { id, takenDownAt: null, postAt: { gt: new Date() } }, data: { postAt: null } });
  revalidatePath("/");
  revalidatePath("/messages");
  return back("/messages", "ok", "Posted now. It shows on their dashboards.");
}

/** Scheduled (not yet live) messages: cancel and remove. */
export async function cancelScheduledMessage(formData: FormData) {
  await requireManager();
  const id = String(formData.get("id") ?? "");
  await prisma.message.deleteMany({ where: { id, takenDownAt: null, postAt: { gt: new Date() } } });
  revalidatePath("/messages");
  return back("/messages", "ok", "Cancelled. It will not be posted.");
}

export async function takeDownMessage(formData: FormData) {
  const me = await requireManager();
  const id = String(formData.get("id") ?? "");
  await prisma.message.updateMany({ where: { id, takenDownAt: null }, data: { takenDownAt: new Date(), takenDownBy: me.name } });
  revalidatePath("/");
  revalidatePath("/messages");
  return back("/messages", "ok", "Taken down. It no longer shows on anyone's dashboard.");
}
