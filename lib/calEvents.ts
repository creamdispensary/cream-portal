import { fetchExternalEvents } from "./calendar";
import { prisma } from "./db";
import { addDays, daysBetween, minutesToLabel } from "./time";

export type CalItem = {
  id: string;
  date: string;
  kind: "external" | "event" | "pending" | "approved" | "pto" | "sick" | "shift" | "dayoff";
  title: string;
  time?: string; // events: "7:00 PM"
  detail?: string;
  ev?: { id: string; title: string; date: string; endDate: string; allDay: boolean; start: string; end: string; notes: string }; // only when the viewer may edit
};

const hhmm = (m: number | null) => (m === null ? "" : `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

/** Outlook events (info@ + events@) and events added in this portal; visible to everyone. */
export async function loadEventItems(start: string, end: string, canEdit: boolean): Promise<{ items: CalItem[]; errors: string[] }> {
  const items: CalItem[] = [];
  // Outlook calendars (info@ + events@): visible to everyone who opens the site
  const ext = await fetchExternalEvents(start, end);
  for (const e of ext.events) {
    const span = Math.min(daysBetween(e.start, e.end), 31);
    for (let i = 0; i <= span; i++) {
      const date = addDays(e.start, i);
      if (date >= start && date <= end)
        items.push({ id: `${e.id}:${date}`, date, kind: "external", title: e.title, time: i === 0 && e.time ? e.time : undefined, detail: i > 0 ? "Continues" : e.time ? undefined : "All day" });
    }
  }

  // Events added in this portal: visible to everyone
  const events = await prisma.calendarEvent.findMany({ where: { date: { lte: end }, endDate: { gte: start } } });
  for (const e of events) {
    const span = Math.min(daysBetween(e.date, e.endDate), 31);
    for (let i = 0; i <= span; i++) {
      const date = addDays(e.date, i);
      if (date < start || date > end) continue;
      const time = !e.allDay && e.startMin !== null ? `${minutesToLabel(e.startMin)}${e.endMin !== null ? "-" + minutesToLabel(e.endMin % 1440) : ""}` : undefined;
      items.push({
        id: `ev:${e.id}:${date}`, date, kind: "event", title: e.title, time: i === 0 ? time : undefined,
        detail: [i > 0 ? "Continues" : time ? "" : "All day", e.notes].filter(Boolean).join(" · ") || undefined,
        ev: canEdit ? { id: e.id, title: e.title, date: e.date, endDate: e.endDate, allDay: e.allDay, start: hhmm(e.startMin), end: hhmm(e.endMin), notes: e.notes } : undefined,
      });
    }
  }

  return { items, errors: ext.errors };
}
