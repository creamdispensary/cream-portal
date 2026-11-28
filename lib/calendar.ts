import { addDays } from "./time";
import { graphConfigured, graphToken } from "./mailer";

export type ExternalEvent = {
  id: string;
  title: string;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD inclusive
  time: string | null; // "7:00 PM" or null when all-day
  source: string; // mailbox
};

const cache = new Map<string, { at: number; data: { events: ExternalEvent[]; errors: string[] } }>();

function fmtClock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${ap}`;
}

async function fromGraph(mailbox: string, start: string, end: string): Promise<ExternalEvent[]> {
  const token = await graphToken();
  const qs = new URLSearchParams({
    startDateTime: `${start}T00:00:00`,
    endDateTime: `${addDays(end, 1)}T00:00:00`,
    $top: "250",
    $select: "id,subject,start,end,isAllDay,isCancelled,sensitivity",
    $orderby: "start/dateTime",
  });
  const out: ExternalEvent[] = [];
  let url: string | null = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/calendarView?${qs}`;
  for (let page = 0; url && page < 5; page++) {
    const res: Response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="America/New_York"' },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Graph calendar ${mailbox}: ${res.status}`);
    const j: any = await res.json();
    for (const e of j.value ?? []) {
      if (e.isCancelled) continue;
      const sd = String(e.start.dateTime).slice(0, 10);
      let ed = String(e.end.dateTime).slice(0, 10);
      const allDay = Boolean(e.isAllDay);
      if (allDay) ed = addDays(ed, -1); // Graph all-day ends are exclusive
      else if (String(e.end.dateTime).slice(11, 16) === "00:00" && ed > sd) ed = addDays(ed, -1);
      out.push({
        id: `${mailbox}:${e.id}`,
        title: e.sensitivity === "private" ? "Busy" : e.subject || "(no title)",
        start: sd,
        end: ed < sd ? sd : ed,
        time: allDay ? null : fmtClock(String(e.start.dateTime).slice(11, 16)),
        source: mailbox,
      });
    }
    url = j["@odata.nextLink"] ?? null;
  }
  return out;
}

// Minimal ICS reader for published Outlook calendars (no recurrence expansion: use Graph for that).
function fromIcs(text: string, source: string, start: string, end: string): ExternalEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const out: ExternalEvent[] = [];
  let cur: Record<string, string> | null = null;
  for (const ln of lines) {
    if (ln === "BEGIN:VEVENT") cur = {};
    else if (ln === "END:VEVENT" && cur) {
      const ds = cur["DTSTART"];
      if (ds) {
        const de = cur["DTEND"] ?? ds;
        const allDay = /^\d{8}$/.test(ds);
        const d = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
        let sd = d(ds);
        let ed = d(de);
        let time: string | null = null;
        if (allDay) ed = addDays(ed, -1);
        else if (cur["_DTSTART_RAW"]?.endsWith("Z")) {
          const dt = new Date(`${d(ds)}T${ds.slice(9, 11)}:${ds.slice(11, 13)}:00Z`);
          const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(dt);
          const g = (t: string) => parts.find((p) => p.type === t)!.value;
          sd = `${g("year")}-${g("month")}-${g("day")}`;
          ed = sd;
          time = fmtClock(`${g("hour")}:${g("minute")}`);
        } else time = fmtClock(`${ds.slice(9, 11)}:${ds.slice(11, 13)}`);
        if (ed < sd) ed = sd;
        if (ed >= start && sd <= end && !/CANCELLED/.test(cur["STATUS"] ?? ""))
          out.push({ id: `${source}:${cur["UID"] ?? sd + cur["SUMMARY"]}`, title: cur["SUMMARY"] || "(no title)", start: sd, end: ed, time, source });
      }
      cur = null;
    } else if (cur) {
      const i = ln.indexOf(":");
      if (i > 0) {
        const key = ln.slice(0, i).split(";")[0];
        const val = ln.slice(i + 1).replace(/\\,/g, ",").replace(/\\n/g, " ");
        cur[key] = val;
        if (key === "DTSTART") cur["_DTSTART_RAW"] = val;
      }
    }
  }
  return out;
}

export async function fetchExternalEvents(start: string, end: string) {
  const key = `${start}|${end}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.data;

  const events: ExternalEvent[] = [];
  const errors: string[] = [];
  const mailboxes = (process.env.CAL_MAILBOXES ?? "info@cream.online,events@cream.online").split(",").map((s) => s.trim()).filter(Boolean);
  const icsUrls = (process.env.CAL_ICS_URLS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  if (graphConfigured()) {
    await Promise.all(
      mailboxes.map(async (mb) => {
        try {
          events.push(...(await fromGraph(mb, start, end)));
        } catch (e) {
          errors.push(e instanceof Error ? e.message : String(e));
        }
      }),
    );
  } else if (icsUrls.length) {
    await Promise.all(
      icsUrls.map(async (u, i) => {
        try {
          const r = await fetch(u, { cache: "no-store" });
          if (!r.ok) throw new Error(`ICS ${i + 1}: ${r.status}`);
          events.push(...fromIcs(await r.text(), `ics${i + 1}`, start, end));
        } catch (e) {
          errors.push(e instanceof Error ? e.message : String(e));
        }
      }),
    );
  } else {
    errors.push("Outlook calendars are not connected yet (set the Microsoft Graph variables or CAL_ICS_URLS).");
  }
  const data = { events, errors };
  cache.set(key, { at: Date.now(), data });
  return data;
}
