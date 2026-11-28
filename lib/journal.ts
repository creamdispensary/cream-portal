import { appendFile, mkdir, readdir, readFile } from "fs/promises";
import path from "path";
import { DATA_DIR } from "./paths";

export type JournalLine = {
  ts: string;
  opId: string;
  event: string; // CLOCK_IN | CLOCK_OUT | TIME_CARD | TIME_OFF ...
  status: "intent" | "ok" | "failed";
  userId?: string;
  at?: string; // the moment the person punched
  entryId?: string;
  error?: string;
  data?: Record<string, unknown>;
};

const monthFile = (d = new Date()) => path.join(DATA_DIR, `journal-${d.toISOString().slice(0, 7)}.jsonl`);

/**
 * Append-only record of every save attempt, kept in plain files outside the database.
 * If the database ever loses or rejects a punch, this file still has it.
 */
export async function appendJournal(line: JournalLine): Promise<boolean> {
  try {
    await mkdir(DATA_DIR, { recursive: true });
    await appendFile(monthFile(), JSON.stringify(line) + "\n");
    return true;
  } catch (e) {
    console.error("JOURNAL WRITE FAILED", e);
    return false;
  }
}

export async function readJournal(): Promise<JournalLine[]> {
  let files: string[] = [];
  try { files = (await readdir(DATA_DIR)).filter((f) => /^journal-\d{4}-\d{2}\.jsonl$/.test(f)).sort(); } catch { return []; }
  const out: JournalLine[] = [];
  for (const f of files) {
    for (const l of (await readFile(path.join(DATA_DIR, f), "utf8")).split("\n")) {
      if (!l.trim()) continue;
      try { out.push(JSON.parse(l)); } catch {}
    }
  }
  return out;
}

export type DbPunch = { id: string; userId: string; clockIn: Date; clockOut: Date | null };
export type Missing = { opId: string; kind: "CLOCK_IN" | "CLOCK_OUT"; userId: string; at: string };

/**
 * Pure: which journaled punches never made it into the database?
 * A punch counts as saved when the journal has an "ok" for it, OR the database already holds a matching entry.
 */
export function planReconcile(lines: JournalLine[], entries: DbPunch[]): Missing[] {
  const ok = new Set(lines.filter((l) => l.status === "ok").map((l) => l.opId));
  const seen = new Set<string>();
  const out: Missing[] = [];
  for (const l of lines) {
    if ((l.event !== "CLOCK_IN" && l.event !== "CLOCK_OUT") || l.status === "ok" || ok.has(l.opId) || seen.has(l.opId) || !l.userId || !l.at) continue;
    seen.add(l.opId);
    const at = new Date(l.at).getTime();
    const mine = entries.filter((e) => e.userId === l.userId);
    const present = l.event === "CLOCK_IN"
      ? mine.some((e) => Math.abs(e.clockIn.getTime() - at) < 5000)
      : mine.some((e) => e.clockOut && Math.abs(e.clockOut.getTime() - at) < 5000);
    if (!present) out.push({ opId: l.opId, kind: l.event, userId: l.userId, at: l.at });
  }
  return out;
}
