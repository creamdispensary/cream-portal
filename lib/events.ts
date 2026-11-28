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
});

export function parseEventInput(body: unknown):
  | { ok: true; data: { title: string; date: string; endDate: string; allDay: boolean; startMin: number | null; endMin: number | null; notes: string } }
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
  return { ok: true, data: { title: d.title, date: d.date, endDate, allDay: !timed, startMin: timed ? s : null, endMin: timed ? e : null, notes: d.notes } };
}
