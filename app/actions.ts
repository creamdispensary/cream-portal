"use server";

import { parseContact } from "@/lib/contact";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkLongShifts } from "@/lib/alerts";
import { createSession, destroySession, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { clearAvatar, pickPreset } from "@/lib/avatars";
import { checkClockIn } from "@/lib/clockGate";
import { esc } from "@/lib/mailer";
import { mailRequesterAndManagers } from "@/lib/timeOffMail";
import { guarded } from "@/lib/safeWrite";
import { answerSwap, cancelSwap } from "@/lib/swaps";
import { describeShifts, normalizeShifts } from "@/lib/shifts";
import { addDays, fmtDateLong, fmtDateTime, isValidDate, todayNY } from "@/lib/time";

const attempts = new Map<string, { n: number; first: number }>();

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const rec = attempts.get(email);
  if (rec && Date.now() - rec.first < 15 * 60_000 && rec.n >= 6) redirect("/login?error=Too+many+attempts.+Try+again+in+15+minutes.");

  const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
  // compare even when the user doesn't exist so timing doesn't reveal valid emails
  const ok = await bcrypt.compare(password, user?.passwordHash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali");
  if (!user || !user.active || !ok) {
    const fresh = !rec || Date.now() - rec.first >= 15 * 60_000;
    attempts.set(email, { n: fresh ? 1 : rec!.n + 1, first: fresh ? Date.now() : rec!.first });
    redirect(`/login?error=Incorrect+email+or+password.${String(formData.get("next") ?? "").startsWith("/") ? `&next=${encodeURIComponent(String(formData.get("next")))}` : ""}`);
  }
  attempts.delete(email);
  await createSession(user.id);
  const next = String(formData.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  destroySession();
  redirect("/login");
}

const punchFailed = (what: string, at: Date) =>
  redirect(`/?error=${encodeURIComponent(`We could not save your ${what} (you tried at ${fmtDateTime(at)}). Managers were alerted automatically. Please tell a manager so your time can be entered by hand.`)}`);

export async function clockIn() {
  const u = await requireUser();
  const gate = await checkClockIn();
  if (!gate.allowed) redirect(`/?error=${encodeURIComponent(gate.message)}`);
  const now = new Date();
  const r = await guarded(
    { event: "CLOCK_IN", userId: u.id, at: now, data: { name: u.name } },
    async () => (await prisma.timeEntry.findFirst({ where: { userId: u.id, clockOut: null } })) ?? (await prisma.timeEntry.create({ data: { userId: u.id, clockIn: now } })),
    async (e) => Boolean(await prisma.timeEntry.findUnique({ where: { id: e.id } })),
  );
  if (!r.ok) punchFailed("clock-in", now);
  await checkLongShifts().catch(() => {});
  revalidatePath("/");
}

export async function clockOut() {
  const u = await requireUser();
  const gate = await checkClockIn();
  if (!gate.allowed) redirect(`/?error=${encodeURIComponent(gate.message)}`);
  const now = new Date();
  const r = await guarded(
    { event: "CLOCK_OUT", userId: u.id, at: now, data: { name: u.name } },
    async () => {
      const open = await prisma.timeEntry.findFirst({ where: { userId: u.id, clockOut: null }, orderBy: { clockIn: "desc" } });
      return open ? prisma.timeEntry.update({ where: { id: open.id }, data: { clockOut: now } }) : { id: undefined };
    },
    async (e) => !e.id || Boolean(await prisma.timeEntry.findFirst({ where: { id: e.id, clockOut: { not: null } } })),
  );
  if (!r.ok) punchFailed("clock-out", now);
  revalidatePath("/");
}

const requestSchema = z.object({
  twoWeeks: z.boolean(),
  reason: z.string().trim().min(3, "Additional Information (the reason) is required.").max(2000),
  signature: z.string().trim().min(2, "Type your full name to sign.").max(120),
  days: z
    .array(
      z.object({
        date: z.string().refine(isValidDate, "Invalid date."),
        shift: z.string(),
        usePto: z.boolean().default(false),
        note: z.string().trim().max(500).default(""),
      }),
    )
    .min(1, "Pick at least one day.")
    .max(31),
});

export type TimeOffInput = z.input<typeof requestSchema>;

export async function submitTimeOff(input: TimeOffInput): Promise<{ ok: boolean; error?: string }> {
  const u = await requireUser();
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the form." };
  const d = parsed.data;
  const today = todayNY();
  const dates = d.days.map((x) => x.date);
  if (new Set(dates).size !== dates.length) return { ok: false, error: "Each day can only be listed once." };
  if (dates.some((x) => x < today)) return { ok: false, error: "Days off must be today or later." };
  if (d.twoWeeks && dates.some((x) => x < addDays(today, 14)))
    return { ok: false, error: "You checked 'at least 2 weeks in advance', but at least one day is sooner than that. Uncheck the box or change the dates." };
  const days: { date: string; shift: string; usePto: boolean; note: string }[] = [];
  for (const x of d.days) {
    const shift = normalizeShifts(x.shift);
    if (!shift) return { ok: false, error: "Pick at least one shift (or Full day) for every day." };
    days.push({ date: x.date, shift, usePto: u.ptoEnabled ? x.usePto : false, note: x.note });
  }

  const now = new Date();
  const saved = await guarded(
    { event: "TIME_OFF_REQUEST", userId: u.id, at: now, data: { days: days.map((x) => x.date) } },
    () => prisma.timeOffRequest.create({
    data: {
      userId: u.id,
      requestDate: today, // the submission date is set by the server, not picked by the employee
      submittedAt: now,
      twoWeeksAdvance: d.twoWeeks,
      reason: d.reason,
      employeeSignature: d.signature,
      signedAt: now,
      days: { create: days },
    },
  }),
    async (r) => Boolean(await prisma.timeOffRequest.findUnique({ where: { id: r.id } })),
  );
  if (!saved.ok) return { ok: false, error: "We could not save your request. Managers were alerted automatically. Please tell a manager." };

  // confirmation to the requester + heads-up to every manager (one email, requester in To, managers in Cc)
  const rows = days
    .map((x) => `<tr><td>${esc(fmtDateLong(x.date))}</td><td>${esc(describeShifts(x.shift))}</td>${u.ptoEnabled ? `<td>${x.usePto ? "Yes" : "No"}</td>` : ""}<td>${esc(x.note || "-")}</td></tr>`)
    .join("");
  const html = `
    <p><strong>${esc(u.name)}</strong> submitted a time-off request. It is <strong>waiting for approval</strong>.</p>
    <p><strong>Submitted:</strong> ${esc(fmtDateTime(now))}<br>
    <strong>Submitted 2+ weeks in advance:</strong> ${d.twoWeeks ? "Yes" : "No"}</p>
    <table cellpadding="6" border="1" style="border-collapse:collapse"><tr><th>Day</th><th>Shift</th>${u.ptoEnabled ? "<th>Use PTO?</th>" : ""}<th>Note</th></tr>${rows}</table>
    <p><strong>Reason:</strong> ${esc(d.reason)}</p>
    <p>${esc(u.name)} will get another email when it is approved or denied. Managers can review it in the portal under Scheduling &amp; Payroll &gt; Time Off.</p>`;
  await mailRequesterAndManagers(u.email, `Time-off request submitted: ${u.name} (${fmtDateLong(today)})`, html);
  revalidatePath("/");
  return { ok: true };
}

export async function requestCancel(formData: FormData) {
  const u = await requireUser();
  const id = String(formData.get("id") ?? "");
  const r = await prisma.timeOffRequest.findUnique({ where: { id }, include: { days: { orderBy: { date: "asc" } } } });
  if (!r || r.userId !== u.id) redirect("/?error=Request+not+found.");
  if (!["PENDING", "APPROVED"].includes(r!.status) || r!.cancelStatus === "PENDING") redirect("/?error=That+request+can%27t+be+cancelled.");
  await prisma.timeOffRequest.update({ where: { id }, data: { cancelStatus: "PENDING", cancelRequestedAt: new Date(), cancelComments: "" } });
  const list = r!.days.map((d) => `<li>${esc(fmtDateLong(d.date))} &middot; ${esc(describeShifts(d.shift))}</li>`).join("");
  const html = `<p><strong>${esc(u.name)}</strong> asked to <strong>cancel</strong> a time-off request (currently ${r!.status.toLowerCase()}).</p><ul>${list}</ul><p>An admin can approve or deny it on the portal Dashboard under Time-off requests.</p>`;
  await mailRequesterAndManagers(u.email, `Cancellation requested: ${u.name}`, html);
  revalidatePath("/");
  redirect("/?ok=Cancellation+sent+to+your+managers+for+approval.");
}

export async function dismissNotices(ids: string[]) {
  const u = await requireUser();
  await prisma.notification.updateMany({ where: { id: { in: ids }, userId: u.id, seenAt: null }, data: { seenAt: new Date() } });
}

/** "Got it" on a banner message: it stops showing for this person only. */
export async function ackMessage(id: string) {
  const u = await requireUser();
  const m = await prisma.message.findUnique({ where: { id }, select: { id: true } });
  if (!m) return;
  await prisma.messageAck.upsert({ where: { messageId_userId: { messageId: id, userId: u.id } }, create: { messageId: id, userId: u.id }, update: {} });
}

export async function changePassword(formData: FormData) {
  const u = await requireUser();
  const cur = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const again = String(formData.get("again") ?? "");
  const fail = (m: string): never => redirect(`/account/profile?error=${encodeURIComponent(m)}#pw`);
  if (!(await bcrypt.compare(cur, u.passwordHash))) fail("Your current password is not correct.");
  if (next.length < 8) fail("The new password must be at least 8 characters.");
  if (next !== again) fail("The two new passwords don't match.");
  if (next === cur) fail("Choose a password different from the current one.");
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(next, 10) } });
  redirect("/account/profile?ok=Your+password+was+changed.");
}

/** Employees edit only their own phone, home address and email (email needs the current password). */
export async function saveProfile(formData: FormData) {
  const u = await requireUser();
  const fail = (m: string): never => redirect(`/account/profile?error=${encodeURIComponent(m)}`);
  const c = parseContact(formData);
  if (!c.ok) fail(c.error);
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Enter a valid email address.");
  const changingEmail = email !== u.email.toLowerCase();
  if (changingEmail) {
    const cur = String(formData.get("current") ?? "");
    if (!(await bcrypt.compare(cur, u.passwordHash))) fail("To change your email, enter your current password.");
    if (await prisma.user.findFirst({ where: { email, NOT: { id: u.id } } })) fail("That email is already used by another account.");
  }
  await prisma.user.update({ where: { id: u.id }, data: { ...c.value!, email } });
  revalidatePath("/account/profile");
  redirect("/account/profile?ok=Your+profile+was+saved.");
}

/* ---------- shift swaps (employee side) ---------- */
export async function answerSwapAction(formData: FormData) {
  const me = await requireUser();
  const accept = String(formData.get("answer")) === "accept";
  const r = await answerSwap({ id: me.id, name: me.name }, String(formData.get("id") ?? ""), accept);
  revalidatePath("/"); revalidatePath("/manager/swaps");
  redirect(`/?${r.ok ? "ok" : "error"}=${encodeURIComponent(r.ok ? r.message : r.error)}`);
}

export async function cancelSwapAction(formData: FormData) {
  const me = await requireUser();
  const r = await cancelSwap({ id: me.id, name: me.name }, String(formData.get("id") ?? ""));
  revalidatePath("/"); revalidatePath("/manager/swaps");
  redirect(`/?${r.ok ? "ok" : "error"}=${encodeURIComponent(r.ok ? r.message : r.error)}`);
}

/* ---------- avatar (own profile picture) ---------- */
export async function chooseAvatar(formData: FormData) {
  const u = await requireUser();
  const err = await pickPreset(u.id, String(formData.get("slug") ?? ""));
  revalidatePath("/"); revalidatePath("/account/profile");
  redirect(err ? `/account/profile?error=${encodeURIComponent(err)}#avatar` : "/account/profile?ok=Your+picture+was+saved.#avatar");
}

export async function removeAvatar() {
  const u = await requireUser();
  await clearAvatar(u.id);
  revalidatePath("/"); revalidatePath("/account/profile");
  redirect("/account/profile?ok=Your+picture+was+removed.+The+star+is+back.#avatar");
}
