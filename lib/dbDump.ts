import { Prisma } from "@prisma/client";
import { gzipSync } from "zlib";
import { prisma } from "./db";

/** Every table, as one compressed JSON file: the complete copy used to rebuild the database if the host ever loses it. */
export async function dumpDatabase(now = new Date()): Promise<{ buf: Buffer; tables: number; rows: number }> {
  const out: Record<string, unknown[]> = {};
  let rows = 0;
  for (const m of Prisma.dmmf.datamodel.models) {
    const delegate = (prisma as unknown as Record<string, { findMany: () => Promise<unknown[]> }>)[m.name.charAt(0).toLowerCase() + m.name.slice(1)];
    out[m.name] = delegate ? await delegate.findMany() : [];
    rows += out[m.name].length;
  }
  const json = JSON.stringify({ createdAt: now.toISOString(), format: "cream-db-dump-1", tables: out }, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  return { buf: gzipSync(Buffer.from(json)), tables: Object.keys(out).length, rows };
}
