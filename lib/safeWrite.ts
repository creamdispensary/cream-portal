import { randomUUID } from "crypto";
import { appendJournal } from "./journal";
import { raiseAlert } from "./sentinel";

export type Guarded<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Runs a database save with a safety net:
 *  1. writes the intent to the journal file first,
 *  2. runs the save,
 *  3. reads it back to prove it is really there (when `verify` is given),
 *  4. on any failure, alerts the owner immediately and tells the caller so the person is not left guessing.
 */
export async function guarded<T extends { id?: string }>(
  op: { event: string; userId?: string; at?: Date; data?: Record<string, unknown> },
  fn: () => Promise<T>,
  verify?: (value: T) => Promise<boolean>,
): Promise<Guarded<T>> {
  const opId = randomUUID();
  const base = { opId, event: op.event, userId: op.userId, at: (op.at ?? new Date()).toISOString(), data: op.data };
  await appendJournal({ ...base, ts: new Date().toISOString(), status: "intent" });
  try {
    const value = await fn();
    if (verify && !(await verify(value))) throw new Error("The save finished but reading it back did not find it.");
    await appendJournal({ ...base, ts: new Date().toISOString(), status: "ok", entryId: value?.id });
    return { ok: true, value };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await appendJournal({ ...base, ts: new Date().toISOString(), status: "failed", error: msg });
    await raiseAlert({
      key: `write-failed-${op.event}`,
      title: `FAILED TO SAVE: ${op.event}`,
      detail: `${op.event} could not be saved${op.userId ? ` for user ${op.userId}` : ""} at ${base.at}.\nError: ${msg}\nThe attempt is in the journal (data folder), so it can be recovered with: npm run reconcile`,
      severity: "critical",
      repeatMin: 2,
    });
    return { ok: false, error: msg };
  }
}
