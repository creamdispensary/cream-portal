/**
 * Finds punches that are in the journal but missing from the database.
 *   npm run reconcile            -> lists them
 *   npm run reconcile -- --apply -> puts them back
 */
import { PrismaClient } from "@prisma/client";
import { planReconcile, readJournal } from "../lib/journal";

async function main() {
  const prisma = new PrismaClient();
  const lines = await readJournal();
  const entries = await prisma.timeEntry.findMany({ select: { id: true, userId: true, clockIn: true, clockOut: true } });
  const missing = planReconcile(lines, entries);
  if (missing.length === 0) { console.log("Nothing missing: every journaled punch is in the database."); return; }
  for (const m of missing) console.log(`${m.kind}  user ${m.userId}  at ${m.at}`);
  if (!process.argv.includes("--apply")) { console.log(`\n${missing.length} missing. Run with --apply to restore them.`); return; }
  for (const m of missing) {
    const at = new Date(m.at);
    if (m.kind === "CLOCK_IN") {
      await prisma.timeEntry.create({ data: { userId: m.userId, clockIn: at, note: "Restored from journal" } });
    } else {
      const open = await prisma.timeEntry.findFirst({ where: { userId: m.userId, clockOut: null, clockIn: { lte: at } }, orderBy: { clockIn: "desc" } });
      if (open) await prisma.timeEntry.update({ where: { id: open.id }, data: { clockOut: at } });
      else console.log(`  (no open entry to close for ${m.userId}; enter this clock-out by hand)`);
    }
  }
  console.log("Restored.");
}
main();
