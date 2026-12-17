/** Pure rules for shift swaps (no database), so they can be unit tested. */
import { fmtDateLong, minutesToLabel, mondayOf } from "./time";

export type SwapRow = {
  id?: string; userId: string | null; date: string; slot: string;
  startMin: number | null; endMin: number | null; label: string;
  nameOnSheet?: string; jobTitle?: string; col?: number;
};
export type Blocked = { userId: string; date: string; slot: string };

export const SLOT_LABEL: Record<string, string> = { OPEN: "Open", SHIFT2: "Shift 2", CLOSE: "Close" };
const MARKER_LABELS = ["TIME_OFF", "PTO", "UNAVAILABLE"]; // not workable shifts (UNAVAILABLE = gray regular day off)

/** A normal shift with start and end times (notes like "Break Coverage" and day-off markers cannot be swapped). */
export const isTimedWork = (r: Pick<SwapRow, "startMin" | "endMin" | "label">): boolean =>
  r.startMin !== null && r.endMin !== null && !MARKER_LABELS.includes(r.label);

export const describeSwapShift = (r: Pick<SwapRow, "date" | "slot" | "startMin" | "endMin">): string =>
  `${fmtDateLong(r.date)} · ${SLOT_LABEL[r.slot] ?? r.slot} · ${minutesToLabel(r.startMin!)} to ${minutesToLabel(r.endMin! % 1440)}`;

/** The same scheduled shift? (matched by owner, day, slot and times) */
export const sameShift = (a: SwapRow, b: SwapRow) =>
  a.userId === b.userId && a.date === b.date && a.slot === b.slot && a.startMin === b.startMin && a.endMin === b.endMin;

export const shiftKey = (userId: string, date: string, slot: string, s: number, e: number) => `${userId}|${date}|${slot}|${s}|${e}`;

const span = (r: { startMin: number | null; endMin: number | null }) => {
  const s = r.startMin!, e = r.endMin!;
  return [s, e <= s ? e + 1440 : e] as const;
};
const overlaps = (a: SwapRow, b: SwapRow) => { const [s1, e1] = span(a), [s2, e2] = span(b); return s1 < e2 && s2 < e1; };

/**
 * Why a swap cannot go ahead (empty = fine).
 * `others` = every scheduled row of the two people on the two days (including the two shifts themselves).
 * `marked` = either shift already carries a sick / PTO / no-show / requested-off mark.
 * `blocked` = (person, day, slot) already covered by approved or pending time off.
 */
export function swapIssues(i: {
  requesterId: string; partnerId: string; mine: SwapRow | null; theirs: SwapRow; others: SwapRow[];
  marked: boolean; blocked: Blocked[]; today: string; partnerName?: string; requesterName?: string;
}): { problems: string[]; warnings: string[] } {
  const out: string[] = [];
  const warn: string[] = []; // time off: shown to the managers, who decide
  const { mine, theirs } = i;
  const who = i.partnerName ?? "They";
  if (i.requesterId === i.partnerId) out.push("You can't swap with yourself.");
  if ((mine && !isTimedWork(mine)) || !isTimedWork(theirs)) out.push("Only shifts that have start and end times can be swapped.");
  if ((mine && mine.date < i.today) || theirs.date < i.today) out.push("Shifts that have already started their day can't be swapped. Pick a shift from today onward.");
  if (mine && mondayOf(mine.date) !== mondayOf(theirs.date)) out.push("Shifts can only be swapped within the same week (Monday to Sunday). Pick one of your shifts from the same week as the shift you clicked.");
  if (i.marked) out.push("One of the shifts is marked sick, PTO, no show or requested off, so it can't be swapped.");
  if (out.length) return { problems: out, warnings: warn };

  // after the swap: requester holds `theirs`, partner holds `mine`
  const SLOT_WORD: Record<string, string> = { OPEN: "opening", SHIFT2: "mid-day", CLOSE: "closing" };
  const SLOT_ORDER = ["OPEN", "SHIFT2", "CLOSE"];
  const check = (receiverId: string, incoming: SwapRow, leaving: SwapRow | null, name: string) => {
    const you = name === "You";
    const day = fmtDateLong(incoming.date);
    // the shifts of that day this person is scheduled off for (black / PTO cells and time off requests; a gray regular day off does not block)
    const off = new Set<string>();
    for (const b of i.blocked) if (b.userId === receiverId && b.date === incoming.date) off.add(b.slot);
    for (const o of i.others) if (o.userId === receiverId && o.date === incoming.date && MARKER_LABELS.includes(o.label) && o.label !== "UNAVAILABLE") off.add(o.slot);
    if (off.has(incoming.slot)) {
      const words = SLOT_ORDER.filter((x) => off.has(x)).map((x) => SLOT_WORD[x]);
      const which = words.length === SLOT_ORDER.length ? "all day" : `for the ${words.join(" and ")} shift${words.length > 1 ? "s" : ""}`;
      warn.push(`${you ? "You are" : `${name} is`} scheduled off ${which} on ${day}, but ${you ? "you" : "they"} would take the ${SLOT_WORD[incoming.slot] ?? "that"} shift.`);
    }
    for (const o of i.others) {
      if (o.userId !== receiverId || o.date !== incoming.date) continue;
      if (leaving && sameShift(o, leaving)) continue; // that shift is being given away
      if (isTimedWork(o) && overlaps(o, incoming)) out.push(`${you ? "You would" : `${name} would`} be double-booked on ${day} (${you ? "you already work" : "already works"} ${minutesToLabel(o.startMin!)} to ${minutesToLabel(o.endMin! % 1440)}).`);
    }
  };
  check(i.requesterId, theirs, mine, i.requesterName ?? "You");
  if (mine) check(i.partnerId, mine, theirs, who); // a pick-up gives nothing back, so only the person taking the shift is checked
  return { problems: [...new Set(out)], warnings: [...new Set(warn)] };
}

/** Hard blocks only (time off is a warning for the managers, not a block). */
export const swapProblems = (i: Parameters<typeof swapIssues>[0]): string[] => swapIssues(i).problems;

/** Name, title and column a shift takes on when it moves to another person's column on the sheet. */
export function identityFor(rowsThatWeek: SwapRow[], userId: string, user: { name: string; scheduleName: string | null; jobTitle: string }) {
  const own = rowsThatWeek.find((r) => r.userId === userId && r.nameOnSheet);
  return own
    ? { nameOnSheet: own.nameOnSheet!, jobTitle: own.jobTitle || user.jobTitle, col: own.col ?? 1000 }
    : { nameOnSheet: user.scheduleName?.trim() || user.name, jobTitle: user.jobTitle, col: 1000 };
}

export const SWAP_STATUS_LABEL: Record<string, string> = {
  PENDING_PARTNER: "Waiting for the other employee",
  PENDING_MANAGER: "Waiting for a manager",
  APPROVED: "Approved",
  DENIED: "Denied by a manager",
  DECLINED: "Declined by the other employee",
  CANCELLED: "Cancelled",
};
export const OPEN_SWAP = ["PENDING_PARTNER", "PENDING_MANAGER"];
