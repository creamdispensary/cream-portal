import { z } from "zod";
import { isValidDate } from "./time";

const hm = (s: string | undefined) => {
  const m = (s ?? "").match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const schema = z.object({
  title: z.string().trim().min(1, "Give the event a title.").max(120),
  date: z.string().refine(isValidDate, "Pick a valid date."),
  endDate: z.string().optional(),
  allDay: z.boolean(),
  start: z.string().optional(),
  end: z.string().optional(),
  notes: z.string().trim().max(500).default(""),
  visibleTo: z.array(z.string().min(1).max(60)).max(200).optional(),
});

export function parseEventInput(body: unknown):
  | { ok: true; data: { title: string; date: string; endDate: string; allDay: boolean; startMin: number | null; endMin: number | null; notes: string; visibleTo?: string } }
  | { ok: false; error: string } {
  const p = schema.safeParse(body);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the event." };
  const d = p.data;
  const endDate = d.endDate && d.endDate !== "" ? d.endDate : d.date;
  if (!isValidDate(endDate) || endDate < d.date) return { ok: false, error: "The end date can't be before the start date." };
  const s = hm(d.start);
  const e = hm(d.end);
  const timed = !d.allDay && s !== null;
  if (!d.allDay && s === null) return { ok: false, error: "Enter a start time or tick All day." };
  return { ok: true, data: { title: d.title, date: d.date, endDate, allDay: !timed, startMin: timed ? s : null, endMin: timed ? e : null, notes: d.notes, ...(d.visibleTo ? { visibleTo: [...new Set(d.visibleTo)].join(",") } : {}) } };
}

/** Stored list of people an event is limited to ("" = everyone). */
export const splitVisible = (v: string | null | undefined): string[] => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/** May this viewer see the event? Managers always can; a limited event is otherwise only for the people picked. */
export function canSeeEvent(visibleTo: string | null | undefined, viewer: { id: string; manager: boolean } | null): boolean {
  const ids = splitVisible(visibleTo);
  if (ids.length === 0) return true;
  return Boolean(viewer && (viewer.manager || ids.includes(viewer.id)));
}
