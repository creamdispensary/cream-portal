/** Pure helpers for the Google Drive copy (no network, so they can be unit tested). */
export function multipartBody(boundary: string, metadata: object, data: Buffer, mime: string): Buffer {
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`;
  return Buffer.concat([Buffer.from(head), data, Buffer.from(`\r\n--${boundary}--`)]);
}

/** Dated copies to delete, keeping the newest `keep` (names must contain a YYYY-MM-DD date). */
export function pruneByDate<T extends { name: string }>(files: T[], prefix: string, keep: number): T[] {
  const re = new RegExp(`^${prefix}\\d{4}-\\d{2}-\\d{2}\\.`);
  const dated = files.filter((f) => re.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
  return dated.slice(0, Math.max(0, dated.length - keep));
}

export const driveConfigured = (env: Record<string, string | undefined> = process.env) =>
  Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);

/** Escape a value for a Drive search query. */
export const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
