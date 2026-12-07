import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "fs/promises";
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

/**
 * Pure: the journal lines that remain after a time entry is deleted. Every line that belongs to a save of that entry
 * (matched by its entry id, or by the shared opId of the intent/ok/failed lines of the same save) is dropped.
 * Lines that cannot be read are kept untouched.
 */
export function withoutEntry(rawLines: string[], entryId: string): { keep: string[]; removed: number } {
  const parsed = rawLines.map((raw) => { try { return { raw, line: JSON.parse(raw) as JournalLine }; } catch { return { raw, line: null }; } });
  const ops = new Set<string>();
  for (const { line } of parsed) if (line && (line.entryId === entryId || (line.data as { id?: string } | undefined)?.id === entryId)) ops.add(line.opId);
  const keep: string[] = [];
  let removed = 0;
  for (const { raw, line } of parsed) { if (line && ops.has(line.opId)) removed++; else keep.push(raw); }
  return { keep, removed };
}

/** Removes every journal record of a deleted time entry from the monthly journal files. Returns how many lines went. */
export async function purgeEntryFromJournal(entryId: string): Promise<number> {
  let files: string[] = [];
  try { files = (await readdir(DATA_DIR)).filter((f) => /^journal-\d{4}-\d{2}\.jsonl$/.test(f)); } catch { return 0; }
  let total = 0;
  for (const f of files) {
    const file = path.join(DATA_DIR, f);
    const lines = (await readFile(file, "utf8")).split("\n").filter((l) => l.trim());
    const { keep, removed } = withoutEntry(lines, entryId);
    if (!removed) continue;
    const tmp = `${file}.tmp`;
    await writeFile(tmp, keep.length ? keep.join("\n") + "\n" : "");
    await rename(tmp, file); // swap in the cleaned file in one step
    total += removed;
  }
  return total;
}
