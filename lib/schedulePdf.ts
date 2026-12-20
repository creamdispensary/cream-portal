import { addDays, isValidDate, weekdayOf } from "./time";

export type Slot = "OPEN" | "SHIFT2" | "CLOSE";
export type ParsedShift = {
  date: string;
  slot: Slot;
  name: string;
  jobTitle: string;
  startMin: number | null;
  endMin: number | null;
  label: string; // non-time text such as "Break Coverage / As Needed"
};
export type ParsedMarker = {
  date: string;
  name: string;
  kind: "UNAVAILABLE" | "TIME_OFF" | "PTO"; // gray = unavailable, black = approved time off, dark blue = approved time off using PTO
  slots: Slot[];
};
export type ParsedSchedule = {
  weekStart: string;
  weekEnd: string;
  employees: { name: string; jobTitle: string }[];
  shifts: ParsedShift[];
  markers: ParsedMarker[];
  warnings: string[];
};

type TextItem = { str: string; x: number; y: number; w: number; h: number };
type Fill = { x0: number; x1: number; yb: number; yt: number; kind: "gray" | "black" | "blue" };

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SLOTS: Slot[] = ["OPEN", "SHIFT2", "CLOSE"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const mul = (a: number[], b: number[]) => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];

/** "08:30am-4:30pm", "4pm - 10:15pm" -> minutes after midnight. */
export function parseTimeRange(text: string): { startMin: number; endMin: number } | null {
  const m = text
    .trim()
    .match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (!m) return null;
  const conv = (h: string, mi: string | undefined, ap: string) => {
    let hh = Number(h) % 12;
    if (ap.toLowerCase() === "pm") hh += 12;
    return hh * 60 + Number(mi ?? 0);
  };
  const startMin = conv(m[1], m[2], m[3]);
  const endMin = conv(m[4], m[5], m[6]);
  if (Number(m[1]) > 12 || Number(m[4]) > 12 || (m[2] && Number(m[2]) > 59) || (m[5] && Number(m[5]) > 59)) return null;
  return { startMin, endMin };
}

/** `yearHint` = the year the week starts in; `endYearHint` = the year it ends in when the header says "2026 - 2027". */
export function parseWeek(text: string, yearHint: number | null, endYearHint: number | null = null): { start: string; end: string } | null {
  const m = text.match(/([A-Za-z]+)\.?\s+(\d{1,2})\s*[-–]\s*(?:([A-Za-z]+)\.?\s+)?(\d{1,2})/);
  if (!m || yearHint === null) return null;
  const sm = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3)));
  const em = m[3] ? MONTHS.findIndex((x) => x.startsWith(m[3].toLowerCase().slice(0, 3))) : sm;
  if (sm < 0 || em < 0) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  const start = `${yearHint}-${p(sm + 1)}-${p(Number(m[2]))}`;
  const endYear = em < sm ? (endYearHint && endYearHint > yearHint ? endYearHint : yearHint + 1) : yearHint; // a week that crosses New Year ends in the next year
  const end = `${endYear}-${p(em + 1)}-${p(Number(m[4]))}`;
  return isValidDate(start) && isValidDate(end) ? { start, end } : null;
}

async function loadPdfjs(): Promise<any> {
  // @ts-ignore legacy build ships without types
  return await import("pdfjs-dist/legacy/build/pdf.mjs");
}

async function readFills(page: any, OPS: any, pageH: number): Promise<Fill[]> {
  const list = await page.getOperatorList();
  const out: Fill[] = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let fill: number[] = [0, 0, 0];
  const stack: { ctm: number[]; fill: number[] }[] = [];
  let pending: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const norm = (v: number[]) => v.map((n) => (n > 1 ? n / 255 : n));
  const paint = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i];
    const args = list.argsArray[i];
    if (fn === OPS.save) stack.push({ ctm: [...ctm], fill: [...fill] });
    else if (fn === OPS.restore) {
      const s = stack.pop();
      if (s) {
        ctm = s.ctm;
        fill = s.fill;
      }
    } else if (fn === OPS.transform) ctm = mul(args as number[], ctm);
    else if (fn === OPS.setFillGray) fill = norm([args[0], args[0], args[0]]);
    else if (fn === OPS.setFillRGBColor) fill = norm([args[0], args[1], args[2]]);
    else if (fn === OPS.constructPath) {
      const [ops, coords] = args as [number[], number[]];
      let c = 0;
      for (const op of ops) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = [coords[c], coords[c + 1], coords[c + 2], coords[c + 3]];
          c += 4;
          const pts = [
            [x, y],
            [x + w, y + h],
          ].map(([px, py]) => [ctm[0] * px + ctm[2] * py + ctm[4], ctm[1] * px + ctm[3] * py + ctm[5]]);
          pending.push({
            x0: Math.min(pts[0][0], pts[1][0]),
            x1: Math.max(pts[0][0], pts[1][0]),
            y0: Math.min(pts[0][1], pts[1][1]),
            y1: Math.max(pts[0][1], pts[1][1]),
          });
        } else if (op === OPS.moveTo || op === OPS.lineTo) c += 2;
        else if (op === OPS.curveTo) c += 6;
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) c += 4;
      }
    } else if (paint.has(fn)) {
      const [r, g, b] = fill;
      const isGray = Math.abs(r - g) < 0.02 && Math.abs(g - b) < 0.02 && r > 0.4 && r < 0.6;
      const isBlack = r < 0.1 && g < 0.1 && b < 0.1;
      const isBlue = r < 0.1 && g > 0.06 && g < 0.2 && b > 0.28 && b < 0.48; // the dark navy used for PTO days (0, 32, 96)
      if (isGray || isBlack || isBlue) {
        for (const q of pending) {
          // Skip hairline borders; real cells are at least ~20pt wide and ~5pt tall.
          if (q.x1 - q.x0 > 20 && q.y1 - q.y0 > 5)
            out.push({ x0: q.x0, x1: q.x1, yb: q.y0, yt: q.y1, kind: isGray ? "gray" : isBlue ? "blue" : "black" });
        }
      }
      pending = [];
    } else if (fn === OPS.endPath) pending = [];
  }
  return out;
}

async function readText(page: any): Promise<TextItem[]> {
  const tc = await page.getTextContent();
  return tc.items
    .filter((it: any) => typeof it.str === "string" && it.str.trim() !== "")
    .map((it: any) => ({ str: it.str.trim(), x: it.transform[4], y: it.transform[5], w: it.width, h: it.height }));
}

/** Join items that sit on one line, left to right. */
function joinLine(items: TextItem[]): string {
  return [...items]
    .sort((a, b) => a.x - b.x)
    .map((i) => i.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function parseSchedulePdf(data: Uint8Array): Promise<ParsedSchedule[]> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: true, isEvalSupported: false }).promise;
  const results: ParsedSchedule[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const pageH = page.view[3] - page.view[1];
    const text = await readText(page);
    const fills = await readFills(page, pdfjs.OPS, pageH);
    results.push(parsePage(text, fills, p));
  }
  return results;
}

export function parsePage(text: TextItem[], fills: Fill[], pageNo = 1): ParsedSchedule {
  const warnings: string[] = [];
  const out: ParsedSchedule = { weekStart: "", weekEnd: "", employees: [], shifts: [], markers: [], warnings };
  const prefix = `Page ${pageNo}: `;

  // ---- Header: Year + Week range ----
  const near = (a: number, b: number, tol = 3) => Math.abs(a - b) <= tol;
  const yearLabel = text.find((t) => /^year:?$/i.test(t.str));
  let year: number | null = null;
  let endYear: number | null = null;
  if (yearLabel) {
    // "Year: 2026" or "Year: 2026 - 2027" (a week that crosses New Year); the words may come as one piece or several
    const wl = text.find((t) => /^week:?$/i.test(t.str) && near(t.y, yearLabel.y, 3) && t.x > yearLabel.x);
    const line = joinLine(text.filter((t) => near(t.y, yearLabel.y, 3) && t.x > yearLabel.x && (!wl || t.x < wl.x)));
    const ys = (line.match(/\b(20\d{2})\b/g) ?? []).map(Number);
    if (ys.length) { year = ys[0]; endYear = ys.length > 1 ? ys[1] : null; }
  }
  const weekLabel = text.find((t) => /^week:?$/i.test(t.str));
  let range: { start: string; end: string } | null = null;
  if (weekLabel) {
    const line = joinLine(text.filter((t) => near(t.y, weekLabel.y, 3) && t.x > weekLabel.x));
    range = parseWeek(line, year, endYear);
  }
  if (!range) {
    warnings.push(prefix + "Could not read the Year / Week header. Expected e.g. 'Year: 2026' and 'Week: November 30 - December 6'.");
    return out;
  }
  out.weekStart = range.start;
  out.weekEnd = range.end;
  if (weekdayOf(range.start) !== 1) warnings.push(prefix + `Week starts on ${range.start}, which is not a Monday.`);
  if (range.end !== addDays(range.start, 6)) warnings.push(prefix + `Week range ${range.start} to ${range.end} is not 7 days.`);

  // ---- Day blocks (label in the left margin) ----
  const labelX = Math.min(...text.filter((t) => DAYS.includes(t.str)).map((t) => t.x), Infinity);
  const dayLabels = text
    .filter((t) => DAYS.includes(t.str) && t.x < labelX + 40)
    .sort((a, b) => b.y - a.y); // top of page first (PDF y grows upward)
  if (dayLabels.length !== 7) warnings.push(prefix + `Expected 7 day blocks, found ${dayLabels.length}.`);

  const employeeSet = new Map<string, string>();

  dayLabels.forEach((dl, idx) => {
    const dayName = dl.str;
    const date = addDays(range!.start, DAYS.indexOf(dayName));
    if (DAYS[idx] !== dayName) warnings.push(prefix + `Day blocks are out of order near ${dayName}.`);
    const blockTop = dl.y + 6;
    const blockBottom = (dayLabels[idx + 1]?.y ?? 0) + 8;
    const inBlock = text.filter((t) => t.y <= blockTop && t.y > blockBottom - 8 && (idx + 1 >= dayLabels.length || t.y > dayLabels[idx + 1].y + 8));

    // header names on the label's baseline, roles one line below
    const header = inBlock.filter((t) => near(t.y, dl.y, 3) && t.x > labelX + 100);
    if (header.length === 0) {
      warnings.push(prefix + `${dayName}: no employee header row found.`);
      return;
    }
    // names can be split ("John" + "W."); cluster by gap
    header.sort((a, b) => a.x - b.x);
    const clusters: TextItem[][] = [];
    for (const it of header) {
      const prev = clusters[clusters.length - 1];
      const last = prev?.[prev.length - 1];
      if (last && it.x - (last.x + last.w) < 6) prev.push(it);
      else clusters.push([it]);
    }
    const cols = clusters.map((c) => ({ name: joinLine(c), left: c[0].x - 1.5, role: "" }));
    cols.forEach((c, i) => {
      const right = cols[i + 1]?.left ?? Math.max(...fills.map((f) => f.x1), c.left + 80);
      (c as any).right = right;
      (c as any).center = (c.left + right) / 2;
    });

    const roleY = dl.y - 11;
    for (const col of cols as any[]) {
      const items = inBlock.filter((t) => near(t.y, roleY, 3) && t.x >= col.left - 1 && t.x + t.w / 2 < col.right);
      col.role = joinLine(items);
      // a hybrid employee can have a different role on different days; every shift keeps the role printed for that day
      if (!employeeSet.has(col.name) || (!employeeSet.get(col.name) && col.role)) employeeSet.set(col.name, col.role);
    }

    // rows: Open / Shift 2 / Close labels
    const rowLabels: { slot: Slot; y: number }[] = [];
    const openL = inBlock.find((t) => /^open$/i.test(t.str) && t.x < labelX + 100);
    const shiftL = inBlock.find((t) => /^shift\s*2?$/i.test(t.str) && t.x < labelX + 100);
    const closeL = inBlock.find((t) => /^close$/i.test(t.str) && t.x < labelX + 100);
    if (openL) rowLabels.push({ slot: "OPEN", y: openL.y });
    if (shiftL) rowLabels.push({ slot: "SHIFT2", y: shiftL.y });
    if (closeL) rowLabels.push({ slot: "CLOSE", y: closeL.y });
    if (rowLabels.length !== 3) {
      warnings.push(prefix + `${dayName}: expected Open / Shift 2 / Close rows, found ${rowLabels.length}.`);
    }

    for (const col of cols as any[]) {
      const kindsBySlot = new Map<Slot, "gray" | "black" | "blue">();
      for (const row of rowLabels) {
        const cy = row.y + 2; // baseline sits ~2pt above the visual centre of the row
        const f = fills.find((q) => q.x0 <= col.center && q.x1 >= col.center && q.yb <= cy && q.yt >= cy);
        if (f) kindsBySlot.set(row.slot, f.kind);

        const cell = inBlock.filter(
          (t) => near(t.y, row.y, 3.5) && t.x + t.w / 2 >= col.left && t.x + t.w / 2 < col.right,
        );
        const str = joinLine(cell);
        if (!str) continue;
        if (f) warnings.push(prefix + `${dayName} ${col.name} ${row.slot}: text '${str}' sits on a ${f.kind} cell; keeping the shift.`);
        const tr = parseTimeRange(str);
        if (tr) {
          if (tr.endMin <= tr.startMin) warnings.push(prefix + `${dayName} ${col.name}: '${str}' ends before it starts; check this shift.`);
          out.shifts.push({ date, slot: row.slot, name: col.name, jobTitle: col.role, startMin: tr.startMin, endMin: tr.endMin, label: "" });
        } else {
          out.shifts.push({ date, slot: row.slot, name: col.name, jobTitle: col.role, startMin: null, endMin: null, label: str });
        }
      }
      for (const kind of ["gray", "black", "blue"] as const) {
        const slots = SLOTS.filter((s) => kindsBySlot.get(s) === kind);
        if (slots.length)
          out.markers.push({ date, name: col.name, kind: kind === "gray" ? "UNAVAILABLE" : kind === "blue" ? "PTO" : "TIME_OFF", slots });
      }
    }
  });

  out.employees = [...employeeSet.entries()].map(([name, jobTitle]) => ({ name, jobTitle }));
  if (out.shifts.length === 0) warnings.push(prefix + "No shifts were found on this page.");
  return out;
}
