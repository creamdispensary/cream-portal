import { prisma } from "./db";
import { esc, sendMail } from "./mailer";
import { notify } from "./notify";
import { guarded } from "./safeWrite";
import { emailNote, managerEmails, recipientsFor } from "./timeOffMail";
import { identityFor, isTimedWork, describeSwapShift, OPEN_SWAP, shiftKey, swapIssues, type SwapRow } from "./swapCore";
import { addDays, mondayOf, todayNY } from "./time";
import { SLOTS, slotsForShift } from "./week";

export type Result = { ok: true; message: string } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });
const appUrl = () => (process.env.APP_URL ?? "https://cream-portal.onrender.com").replace(/\/$/, "");

type ShiftDb = { id: string; userId: string | null; date: string; slot: string; startMin: number | null; endMin: number | null; label: string; nameOnSheet: string; jobTitle: string; col: number };
const asRow = (r: ShiftDb): SwapRow => ({ id: r.id, userId: r.userId, date: r.date, slot: r.slot, startMin: r.startMin, endMin: r.endMin, label: r.label, nameOnSheet: r.nameOnSheet, jobTitle: r.jobTitle, col: r.col });

/** Everything that can stop a swap right now: overlap, time off, sick/PTO marks, past dates. */
async function problemsFor(requesterId: string, partnerId: string, mine: ShiftDb | null, theirs: ShiftDb, partnerName: string, today: string, requesterName?: string) {
  const dates = [...new Set([mine?.date ?? theirs.date, theirs.date])];
  const [others, marks, offDays] = await Promise.all([
    prisma.scheduleShift.findMany({ where: { userId: { in: [requesterId, partnerId] }, date: { in: dates } } }),
    prisma.sickLog.findMany({ where: { userId: { in: [requesterId, partnerId] }, date: { in: dates } } }),
    prisma.timeOffDay.findMany({ where: { date: { in: dates }, request: { userId: { in: [requesterId, partnerId] }, status: { in: ["PENDING", "APPROVED"] } } }, include: { request: true } }),
  ]);
  const hit = (m: { userId: string; date: string; slot: string }, r: ShiftDb) => m.userId === r.userId && m.date === r.date && (m.slot === "" || m.slot === r.slot);
  const marked = marks.some((m: { userId: string; date: string; slot: string }) => (mine && hit(m, mine)) || hit(m, theirs));
  const blocked = offDays.flatMap((d: { date: string; shift: string; request: { userId: string } }) => slotsForShift(d.shift).map((i) => ({ userId: d.request.userId, date: d.date, slot: SLOTS[i] })));
  return swapIssues({ requesterId, partnerId, mine: mine ? asRow(mine) : null, theirs: asRow(theirs), others: others.map(asRow), marked, blocked, today, partnerName, requesterName });
}

/** Upcoming shifts of this person that could be offered in a swap. */
export async function mySwapShifts(userId: string, now = new Date(), weekOf?: string) {
  const today = todayNY(now);
  const [rows, marks, open] = await Promise.all([
    prisma.scheduleShift.findMany({ where: { userId, date: { gte: today, lte: addDays(today, 60) } }, orderBy: [{ date: "asc" }, { startMin: "asc" }] }),
    prisma.sickLog.findMany({ where: { userId, date: { gte: today } } }),
    prisma.shiftSwap.findMany({ where: { status: { in: OPEN_SWAP }, OR: [{ requesterId: userId }, { partnerId: userId }] } }),
  ]);
  const busy = new Set<string>();
  for (const s of open) { if (s.kind !== "PICKUP") busy.add(shiftKey(s.requesterId, s.myDate, s.mySlot, s.myStart, s.myEnd)); busy.add(shiftKey(s.partnerId, s.theirDate, s.theirSlot, s.theirStart, s.theirEnd)); }
  return rows
    .filter((r: ShiftDb) => (!weekOf || mondayOf(r.date) === mondayOf(weekOf)) && isTimedWork(r) && !marks.some((m: { date: string; slot: string }) => m.date === r.date && (m.slot === "" || m.slot === r.slot)) && !busy.has(shiftKey(userId, r.date, r.slot, r.startMin!, r.endMin!)))
    .map((r: ShiftDb) => ({ id: r.id, date: r.date, label: describeSwapShift(r) }));
}

const wrap = (title: string, body: string) => `<p><strong>${esc(title)}</strong></p>${body}`;
const swapTable = (s: { requester: { name: string }; partner: { name: string }; myDesc: string; theirDesc: string; note: string; kind?: string }) =>
  s.kind === "PICKUP" ? `<ul><li><strong>${esc(s.requester.name)}</strong> takes: ${esc(s.theirDesc)} (from <strong>${esc(s.partner.name)}</strong>, nothing given in return)</li></ul>${s.note ? `<p>Note: ${esc(s.note)}</p>` : ""}` :
  `<ul><li><strong>${esc(s.requester.name)}</strong> gives: ${esc(s.myDesc)}</li><li><strong>${esc(s.partner.name)}</strong> gives: ${esc(s.theirDesc)}</li></ul>${s.note ? `<p>Note: ${esc(s.note)}</p>` : ""}`;

async function mail(to: string, cc: string[], subject: string, html: string) {
  const r = recipientsFor(to, cc); // no fallback address: these are person-to-person emails
  return sendMail({ to: r.to, cc: r.cc, subject, html, text: html.replace(/<[^>]+>/g, " ") });
}

/** An employee clicks someone else's shift and offers one of their own in return. */
export async function createSwap(me: { id: string; name: string; email: string }, theirSid: string, mySid: string, note: string, now = new Date()): Promise<Result> {
  const today = todayNY(now);
  const [theirs, mine] = await Promise.all([prisma.scheduleShift.findUnique({ where: { id: theirSid } }), prisma.scheduleShift.findUnique({ where: { id: mySid } })]);
  if (!theirs || !mine) return fail("That shift is no longer on the schedule. Refresh the page and try again.");
  if (mine.userId !== me.id) return fail("You can only offer your own shifts.");
  if (!theirs.userId) return fail("That shift isn't linked to an employee account yet, so it can't be swapped. Ask a manager.");
  if (theirs.userId === me.id) return fail("That's your own shift. Click someone else's shift to swap with them.");
  const partner = await prisma.user.findUnique({ where: { id: theirs.userId } });
  if (!partner || !partner.active) return fail("That employee isn't active.");

  const issues = await problemsFor(me.id, partner.id, mine, theirs, partner.name, today, me.name);
  if (issues.problems.length) return fail(issues.problems.join(" "));
  const heads = issues.warnings.length ? ` Heads-up for the manager: ${issues.warnings.join(" ")}` : ""; // time off does not block a request; the manager decides
  const open = await prisma.shiftSwap.findMany({ where: { status: { in: OPEN_SWAP } } });
  const keys = new Set(open.flatMap((s: { requesterId: string; partnerId: string; myDate: string; mySlot: string; myStart: number; myEnd: number; theirDate: string; theirSlot: string; theirStart: number; theirEnd: number }) => [shiftKey(s.requesterId, s.myDate, s.mySlot, s.myStart, s.myEnd), shiftKey(s.partnerId, s.theirDate, s.theirSlot, s.theirStart, s.theirEnd)]));
  if (keys.has(shiftKey(me.id, mine.date, mine.slot, mine.startMin!, mine.endMin!)) || keys.has(shiftKey(partner.id, theirs.date, theirs.slot, theirs.startMin!, theirs.endMin!)))
    return fail("One of those shifts is already part of a swap that is waiting for an answer.");

  const g = await guarded({ event: "swap-request", userId: me.id, data: { theirSid, mySid } }, () =>
    prisma.shiftSwap.create({
      data: {
        requesterId: me.id, partnerId: partner.id, note: note.trim().slice(0, 300),
        myDate: mine.date, mySlot: mine.slot, myStart: mine.startMin!, myEnd: mine.endMin!, myDesc: describeSwapShift(mine),
        theirDate: theirs.date, theirSlot: theirs.slot, theirStart: theirs.startMin!, theirEnd: theirs.endMin!, theirDesc: describeSwapShift(theirs),
      },
    }));
  if (!g.ok) return fail(g.error);
  const s = g.value as unknown as { myDesc: string; theirDesc: string; note: string };
  await notify(partner.id, "Shift swap request", `${me.name} would like to swap shifts with you: you take ${s.myDesc}, they take ${s.theirDesc}. Accept or decline on your Home page.`).catch(() => {});
  const status = await mail(partner.email, [me.email], `Shift swap request from ${me.name}`, wrap(`${me.name} would like to swap shifts with you.`, `${swapTable({ requester: me, partner, myDesc: s.myDesc, theirDesc: s.theirDesc, note: s.note })}${issues.warnings.length ? `<p><strong>Note:</strong> ${esc(issues.warnings.join(" "))} A manager will decide.</p>` : ""}<p>Accept or decline on the portal Home page: <a href="${esc(appUrl())}">${esc(appUrl())}</a>. If you accept, a manager still has to approve it.</p>`));
  return { ok: true, message: `Your request was sent to ${partner.name}. ${partner.name} has to accept first, then a manager approves it.${heads ? ` ${issues.warnings.join(" ")} The manager will decide.` : ""} ${status === "SENT" ? `${partner.name} was emailed and will also see it on their Home page.` : "They will see it on their Home page (the email could not be sent)."}` };
}

/** An employee clicks someone else's shift and asks to simply take it over, giving nothing back. */
export async function createPickup(me: { id: string; name: string; email: string }, theirSid: string, note: string, now = new Date()): Promise<Result> {
  const today = todayNY(now);
  const theirs = await prisma.scheduleShift.findUnique({ where: { id: theirSid } });
  if (!theirs) return fail("That shift is no longer on the schedule. Refresh the page and try again.");
  if (!theirs.userId) return fail("That shift isn't linked to an employee account yet, so it can't be taken over. Ask a manager.");
  if (theirs.userId === me.id) return fail("That's your own shift. Click someone else's shift to take it.");
  const partner = await prisma.user.findUnique({ where: { id: theirs.userId } });
  if (!partner || !partner.active) return fail("That employee isn't active.");

  const issues = await problemsFor(me.id, partner.id, null, theirs, partner.name, today, me.name);
  if (issues.problems.length) return fail(issues.problems.join(" "));
  const open = await prisma.shiftSwap.findMany({ where: { status: { in: OPEN_SWAP } } });
  const theirKey = shiftKey(partner.id, theirs.date, theirs.slot, theirs.startMin!, theirs.endMin!);
  if (open.some((o: { partnerId: string; theirDate: string; theirSlot: string; theirStart: number; theirEnd: number; requesterId: string; myDate: string; mySlot: string; myStart: number; myEnd: number; kind: string }) => shiftKey(o.partnerId, o.theirDate, o.theirSlot, o.theirStart, o.theirEnd) === theirKey || (o.kind !== "PICKUP" && shiftKey(o.requesterId, o.myDate, o.mySlot, o.myStart, o.myEnd) === theirKey)))
    return fail("That shift is already part of a request that is waiting for an answer.");

  const g = await guarded({ event: "swap-pickup", userId: me.id, data: { theirSid } }, () =>
    prisma.shiftSwap.create({
      data: {
        kind: "PICKUP", requesterId: me.id, partnerId: partner.id, note: note.trim().slice(0, 300),
        myDate: theirs.date, mySlot: "", myStart: 0, myEnd: 0, myDesc: "",
        theirDate: theirs.date, theirSlot: theirs.slot, theirStart: theirs.startMin!, theirEnd: theirs.endMin!, theirDesc: describeSwapShift(theirs),
      },
    }));
  if (!g.ok) return fail(g.error);
  const s = g.value as unknown as { theirDesc: string; note: string };
  await notify(partner.id, "Shift pick-up request", `${me.name} would like to take your shift: ${s.theirDesc}. They are not giving a shift back. Accept or decline on your Home page.`).catch(() => {});
  const status = await mail(partner.email, [me.email], `${me.name} would like to take your shift`, wrap(`${me.name} would like to take over one of your shifts.`, `${swapTable({ requester: me, partner, myDesc: "", theirDesc: s.theirDesc, note: s.note, kind: "PICKUP" })}${issues.warnings.length ? `<p><strong>Note:</strong> ${esc(issues.warnings.join(" "))} A manager will decide.</p>` : ""}<p>Accept or decline on the portal Home page: <a href="${esc(appUrl())}">${esc(appUrl())}</a>. If you accept, a manager still has to approve it.</p>`));
  return { ok: true, message: `Your request was sent to ${partner.name}. ${partner.name} has to agree first, then a manager approves it.${issues.warnings.length ? ` ${issues.warnings.join(" ")} The manager will decide.` : ""} ${status === "SENT" ? `${partner.name} was emailed and will also see it on their Home page.` : "They will see it on their Home page (the email could not be sent)."}` };
}

/** The other employee accepts or declines. Accepting sends it to the managers. */
export async function answerSwap(me: { id: string; name: string }, id: string, accept: boolean): Promise<Result> {
  const s = await prisma.shiftSwap.findUnique({ where: { id }, include: { requester: true, partner: true } });
  if (!s || s.partnerId !== me.id) return fail("Swap request not found.");
  if (s.status !== "PENDING_PARTNER") return fail("This request was already answered or cancelled.");
  const claimed = await prisma.shiftSwap.updateMany({ where: { id, status: "PENDING_PARTNER" }, data: { status: accept ? "PENDING_MANAGER" : "DECLINED", partnerDecidedAt: new Date() } });
  if (claimed.count === 0) return fail("This request was already answered or cancelled.");
  if (!accept) {
    await notify(s.requesterId, "Shift swap declined", s.kind === "PICKUP" ? `${s.partner.name} declined your request to take ${s.theirDesc}.` : `${s.partner.name} declined your swap request (${s.myDesc} for ${s.theirDesc}).`).catch(() => {});
    await mail(s.requester.email, [s.partner.email], `Shift swap declined by ${s.partner.name}`, wrap(`${s.partner.name} declined the shift swap.`, swapTable(s)));
    return { ok: true, message: "You declined the swap. Nothing changes on the schedule." };
  }
  const warnings = await swapWarningsFor(s);
  const warnText = warnings.length ? ` Note: ${warnings.join(" ")}` : "";
  const mgrs = await prisma.user.findMany({ where: { active: true, role: { in: ["MANAGER", "ADMIN"] } }, select: { id: true } });
  for (const m of mgrs) await notify(m.id, "Shift swap needs approval", s.kind === "PICKUP" ? `${s.requester.name} wants to take ${s.partner.name}'s shift (${s.theirDesc}), nothing in return. ${s.partner.name} agreed. Review under Scheduling & Payroll > Shift Swaps.${warnText}` : `${s.requester.name} and ${s.partner.name} want to swap: ${s.requester.name} gives ${s.myDesc}; ${s.partner.name} gives ${s.theirDesc}. Review under Scheduling & Payroll > Shift Swaps.${warnText}`).catch(() => {});
  const status = await mail(s.requester.email, [...(await managerEmails()), s.partner.email], s.kind === "PICKUP" ? `Shift pick-up needs approval: ${s.requester.name} takes ${s.partner.name}'s shift` : `Shift swap needs approval: ${s.requester.name} and ${s.partner.name}`, wrap(`${s.partner.name} accepted. A manager needs to approve this shift swap.`, `${swapTable(s)}${warnings.length ? `<p><strong>Note:</strong> ${esc(warnings.join(" "))}</p>` : ""}<p>Any manager can approve or deny it under Scheduling &amp; Payroll &gt; Shift Swaps: <a href="${esc(appUrl())}/login?next=/manager/swaps">Open Shift Swaps (sign in if asked)</a></p>`));
  return { ok: true, message: `You accepted. Now a manager has to approve it. ${emailNote(status)}` };
}

/** The person who asked can withdraw it while it is still open. */
export async function cancelSwap(me: { id: string; name: string }, id: string): Promise<Result> {
  const s = await prisma.shiftSwap.findUnique({ where: { id }, include: { requester: true, partner: true } });
  if (!s || s.requesterId !== me.id) return fail("Swap request not found.");
  const claimed = await prisma.shiftSwap.updateMany({ where: { id, status: { in: OPEN_SWAP } }, data: { status: "CANCELLED" } });
  if (claimed.count === 0) return fail("That request can't be cancelled any more.");
  await notify(s.partnerId, "Shift swap cancelled", `${s.requester.name} cancelled the swap request.`).catch(() => {});
  return { ok: true, message: "Swap request cancelled." };
}

/** Any manager approves (the shifts move on the calendar) or denies. */
export async function decideSwap(mgr: { id: string; name: string }, id: string, approve: boolean, comment: string, now = new Date()): Promise<Result> {
  const s = await prisma.shiftSwap.findUnique({ where: { id }, include: { requester: true, partner: true } });
  if (!s) return fail("Swap request not found.");
  if (s.status !== "PENDING_MANAGER") return fail(s.status === "PENDING_PARTNER" ? "The other employee hasn't accepted yet." : "Someone already answered this one.");
  const note = comment.trim().slice(0, 300);

  if (!approve) {
    const c = await prisma.shiftSwap.updateMany({ where: { id, status: "PENDING_MANAGER" }, data: { status: "DENIED", decidedById: mgr.id, decidedByName: mgr.name, decidedAt: new Date(), managerComments: note } });
    if (c.count === 0) return fail("Someone already answered this one.");
    await finish(s, false, mgr.name, note);
    return { ok: true, message: "Swap denied. Both employees were told." };
  }

  // the schedule may have changed since the request: find the two shifts again
  const pickup = s.kind === "PICKUP";
  const mineRow = pickup ? null : await prisma.scheduleShift.findFirst({ where: { userId: s.requesterId, date: s.myDate, slot: s.mySlot, startMin: s.myStart, endMin: s.myEnd } });
  const theirRow = await prisma.scheduleShift.findFirst({ where: { userId: s.partnerId, date: s.theirDate, slot: s.theirSlot, startMin: s.theirStart, endMin: s.theirEnd } });
  if ((!pickup && !mineRow) || !theirRow) return fail("The schedule changed since this was requested (one of the shifts is no longer there). Deny it and ask them to request again.");
  const issues = await problemsFor(s.requesterId, s.partnerId, mineRow, theirRow, s.partner.name, todayNY(now), s.requester.name);
  if (issues.problems.length) return fail(`Can't approve right now: ${issues.problems.join(" ")} You can deny it instead.`); // time off is only a warning: the manager decides

  const rowsMine = await prisma.scheduleShift.findMany({ where: { userId: s.requesterId, date: { gte: mondayOf(s.theirDate), lte: addDays(mondayOf(s.theirDate), 6) } } });
  const rowsTheirs = pickup ? [] : await prisma.scheduleShift.findMany({ where: { userId: s.partnerId, date: { gte: mondayOf(s.myDate), lte: addDays(mondayOf(s.myDate), 6) } } });
  const toRequester = identityFor(rowsMine.map(asRow), s.requesterId, s.requester); // the partner's shift moves into the requester's column
  const toPartner = identityFor(rowsTheirs.map(asRow), s.partnerId, s.partner);

  const g = await guarded({ event: "swap-approve", userId: mgr.id, data: { swap: id } }, async () => {
    await prisma.$transaction([
      ...(mineRow ? [prisma.scheduleShift.update({ where: { id: mineRow.id }, data: { userId: s.partnerId, ...toPartner } })] : []),
      prisma.scheduleShift.update({ where: { id: theirRow.id }, data: { userId: s.requesterId, ...toRequester } }),
      prisma.shiftSwap.update({ where: { id }, data: { status: "APPROVED", decidedById: mgr.id, decidedByName: mgr.name, decidedAt: new Date(), managerComments: note } }),
      ...(pickup ? [] : [prisma.scheduleChange.create({ data: { weekStart: mondayOf(s.myDate), date: s.myDate, employee: s.requester.name, summary: `Shift swap approved: ${s.partner.name} takes ${s.myDesc}`, savedBy: mgr.name } })]),
      prisma.scheduleChange.create({ data: { weekStart: mondayOf(s.theirDate), date: s.theirDate, employee: s.partner.name, summary: `Shift ${pickup ? "pick-up" : "swap"} approved: ${s.requester.name} takes ${s.theirDesc}`, savedBy: mgr.name } }),
    ]);
    return { id };
  });
  if (!g.ok) return fail(`The swap could not be saved (${g.error}). The owner was alerted.`);
  await finish(s, true, mgr.name, note);
  return { ok: true, message: "Swap approved. The calendar now shows the new shifts, and both employees were told." };
}

async function finish(s: { kind?: string; requesterId: string; partnerId: string; requester: { name: string; email: string }; partner: { name: string; email: string }; myDesc: string; theirDesc: string; note: string }, approved: boolean, by: string, comment: string) {
  const word = approved ? "approved" : "denied";
  const kindWord = (s as { kind?: string }).kind === "PICKUP" ? "pick-up" : "swap";
  const body = `${swapTable(s)}<p>${approved ? "The schedule has been updated." : "The schedule stays as it was."} Decided by ${esc(by)}.${comment ? ` Comment: ${esc(comment)}` : ""}</p>`;
  for (const id of [s.requesterId, s.partnerId]) await notify(id, `Shift ${kindWord} ${word}`, `The shift ${kindWord} between ${s.requester.name} and ${s.partner.name} was ${word} by ${by}.${comment ? ` ${comment}` : ""}`).catch(() => {});
  await mail(s.requester.email, [...(await managerEmails()), s.partner.email], `Shift ${kindWord} ${word}: ${s.requester.name} and ${s.partner.name}`, wrap(`The shift ${kindWord} was ${word}.`, body));
}

/** Time-off notes for the manager page: who is scheduled off for the shift they would take (empty = no conflict). */
export async function swapWarningsFor(s: { kind?: string; requesterId: string; partnerId: string; myDate: string; mySlot: string; myStart: number; myEnd: number; theirDate: string; theirSlot: string; theirStart: number; theirEnd: number; requester: { name: string }; partner: { name: string } }, now = new Date()): Promise<string[]> {
  const pickup = s.kind === "PICKUP";
  const mine = pickup ? null : await prisma.scheduleShift.findFirst({ where: { userId: s.requesterId, date: s.myDate, slot: s.mySlot, startMin: s.myStart, endMin: s.myEnd } });
  const theirs = await prisma.scheduleShift.findFirst({ where: { userId: s.partnerId, date: s.theirDate, slot: s.theirSlot, startMin: s.theirStart, endMin: s.theirEnd } });
  if ((!pickup && !mine) || !theirs) return [];
  return (await problemsFor(s.requesterId, s.partnerId, mine, theirs, s.partner.name, todayNY(now), s.requester.name)).warnings;
}
