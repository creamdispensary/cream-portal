import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { employeeFolderName, employeeNotesPath } from "../lib/driveCore";
import { putEmployeeNote, resetDriveCache, syncEmployeeFolder, trashEmployeeNote } from "../lib/drive";

/** A tiny in-memory Google Drive, enough for the calls the HR folder code makes. */
type F = { id: string; name: string; mimeType: string; parents: string[]; trashed: boolean; body?: string };
function fakeDrive() {
  const files: F[] = [];
  let n = 0;
  const FOLDER = "application/vnd.google-apps.folder";
  const add = (name: string, mimeType: string, parents: string[], body?: string) => { const f = { id: `id${++n}`, name, mimeType, parents, trashed: false, body }; files.push(f); return f; };
  const unq = (s: string) => s.replace(/\\(.)/g, "$1");
  const res = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  const handler = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.hostname === "oauth2.googleapis.com") return res({ access_token: "t", expires_in: 3600 });
    const m = url.pathname.match(/\/files(?:\/([^/]+))?$/);
    if (url.pathname.startsWith("/upload/")) {
      const text = Buffer.from(init!.body as Buffer).toString("utf8");
      if (method === "PATCH") { files.find((f) => f.id === m![1])!.body = text; return res({ id: m![1] }); }
      const meta = JSON.parse(text.slice(text.indexOf("{"), text.indexOf("}\r\n--") + 1));
      return res({ id: add(meta.name, "application/pdf", meta.parents ?? ["root"], text).id });
    }
    if (method === "GET") {
      const qq = url.searchParams.get("q") ?? "";
      const name = qq.match(/name='((?:\\.|[^'\\])*)'/)?.[1];
      const parent = qq.match(/'([^']+)' in parents/)?.[1];
      const onlyFolders = qq.includes(`mimeType='${FOLDER}'`);
      const noFolders = qq.includes(`mimeType!='${FOLDER}'`);
      const out = files.filter((f) => !f.trashed && (name === undefined || f.name === unq(name)) && (!parent || f.parents.includes(parent)) && (!onlyFolders || f.mimeType === FOLDER) && (!noFolders || f.mimeType !== FOLDER));
      return res({ files: out.map(({ id, name, mimeType }) => ({ id, name, mimeType })) });
    }
    if (method === "POST") { const b = JSON.parse(String(init!.body)); return res({ id: add(b.name, b.mimeType, b.parents ?? ["root"]).id }); }
    if (method === "PATCH") {
      const f = files.find((x) => x.id === m![1])!;
      const b = JSON.parse(String(init!.body || "{}"));
      if (b.name) f.name = b.name;
      if (b.trashed) f.trashed = true;
      const add2 = url.searchParams.get("addParents"), rem = url.searchParams.get("removeParents");
      if (add2) f.parents = [...f.parents.filter((p) => p !== rem), add2];
      return res({ id: f.id });
    }
    return res({}, 404);
  };
  const pathOf = (f: F): string => { const p = files.find((x) => x.id === f.parents[0]); return p ? `${pathOf(p)}/${f.name}` : f.name; };
  return { files, handler, add, tree: () => files.filter((f) => !f.trashed).map(pathOf).sort() };
}

describe("employee folder names", () => {
  it("cleans awkward characters and builds the notes path", () => {
    expect(employeeFolderName("  John   Walker ")).toBe("John Walker");
    expect(employeeFolderName("A/B:C")).toBe("A-B-C");
    expect(employeeNotesPath("Kareem Mercer")).toBe("HR & Employee Records/Employees - Active/Kareem Mercer/Note To Files");
    expect(employeeNotesPath("Kareem Mercer", "terminated")).toBe("HR & Employee Records/Employees - Terminated/Kareem Mercer/Note To Files");
  });
});

describe("HR & Employee Records in Drive", () => {
  let d: ReturnType<typeof fakeDrive>;
  beforeEach(() => {
    resetDriveCache();
    d = fakeDrive();
    vi.stubGlobal("fetch", vi.fn(d.handler));
    process.env.GOOGLE_CLIENT_ID = "x"; process.env.GOOGLE_CLIENT_SECRET = "y"; process.env.GOOGLE_REFRESH_TOKEN = "z"; delete process.env.HR_FOLDER_ID;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("builds the whole tree for a new employee", async () => {
    const r = await syncEmployeeFolder("John Walker", "active");
    expect(r).toMatchObject({ action: "created", notesCreated: true });
    expect(d.tree()).toEqual([
      "HR & Employee Records", "HR & Employee Records/Employees - Active", "HR & Employee Records/Employees - Active/John Walker",
      "HR & Employee Records/Employees - Active/John Walker/Note To Files", "HR & Employee Records/Employees - Terminated",
    ]);
  });

  it("trashes just the named note PDF, and reports a missing one", async () => {
    await putEmployeeNote("John Walker", "keep.pdf", Buffer.from("a"), "application/pdf");
    await putEmployeeNote("John Walker", "gone.pdf", Buffer.from("b"), "application/pdf");
    expect(await trashEmployeeNote("John Walker", "gone.pdf")).toBe("trashed");
    expect(d.tree().filter((x) => x.endsWith(".pdf"))).toEqual(["HR & Employee Records/Employees - Active/John Walker/Note To Files/keep.pdf"]);
    expect(await trashEmployeeNote("John Walker", "gone.pdf")).toBe("missing");
    expect(await trashEmployeeNote("Nobody Here", "x.pdf")).toBe("missing");
    expect(d.tree().some((x) => x.includes("Nobody"))).toBe(false);
  });

  it("reuses an existing folder and only adds what is missing", async () => {
    const hr = d.add("HR & Employee Records", "application/vnd.google-apps.folder", ["root"]);
    const act = d.add("Employees - Active", "application/vnd.google-apps.folder", [hr.id]);
    const john = d.add("Kareem Mercer", "application/vnd.google-apps.folder", [act.id]);
    d.add("Contract.pdf", "application/pdf", [john.id]); // someone's own file stays untouched
    const r = await syncEmployeeFolder("Kareem Mercer", "active");
    expect(r).toMatchObject({ action: "verified", notesCreated: true });
    const again = await syncEmployeeFolder("Kareem Mercer", "active");
    expect(again).toMatchObject({ action: "verified", notesCreated: false });
    expect(d.tree().filter((p) => p.includes("Kareem Mercer"))).toEqual([
      "HR & Employee Records/Employees - Active/Kareem Mercer", "HR & Employee Records/Employees - Active/Kareem Mercer/Contract.pdf", "HR & Employee Records/Employees - Active/Kareem Mercer/Note To Files",
    ]);
    expect(d.files.filter((f) => f.name === "HR & Employee Records")).toHaveLength(1);
  });

  it("terminating moves the whole folder, notes included, and reactivating moves it back", async () => {
    await syncEmployeeFolder("John Walker", "active");
    await putEmployeeNote("John Walker", "Note to File - 2026-12-01 - No break taken.pdf", Buffer.from("pdf"), "application/pdf");
    const t = await syncEmployeeFolder("John Walker", "terminated", { create: false });
    expect(t.action).toBe("moved");
    expect(d.tree()).toContain("HR & Employee Records/Employees - Terminated/John Walker/Note To Files/Note to File - 2026-12-01 - No break taken.pdf");
    expect(d.tree().some((p) => p.startsWith("HR & Employee Records/Employees - Active/John Walker"))).toBe(false);
    await syncEmployeeFolder("John Walker", "active");
    expect(d.tree()).toContain("HR & Employee Records/Employees - Active/John Walker/Note To Files/Note to File - 2026-12-01 - No break taken.pdf");
  });

  it("terminating someone who never had a folder creates nothing", async () => {
    const r = await syncEmployeeFolder("Nobody Here", "terminated", { create: false });
    expect(r.action).toBe("none");
    expect(d.tree().some((p) => p.includes("Nobody Here"))).toBe(false);
  });

  it("saves a note into Note To Files (creating the tree if needed) and replaces a same-named note", async () => {
    const where = await putEmployeeNote("Ana Lopez", "Note to File - 2026-12-02 - No break taken.pdf", Buffer.from("one"), "application/pdf");
    expect(where).toBe("HR & Employee Records/Employees - Active/Ana Lopez/Note To Files");
    await putEmployeeNote("Ana Lopez", "Note to File - 2026-12-02 - No break taken.pdf", Buffer.from("two"), "application/pdf");
    expect(d.tree().filter((p) => p.endsWith(".pdf"))).toHaveLength(1);
  });

  it("renames the folder when the employee's name changes", async () => {
    await syncEmployeeFolder("Jon Walker", "active");
    const r = await syncEmployeeFolder("John Walker", "active", { oldName: "Jon Walker" });
    expect(r.renamed).toBe(true);
    expect(d.tree()).toContain("HR & Employee Records/Employees - Active/John Walker/Note To Files");
    expect(d.tree().some((p) => p.includes("Jon Walker"))).toBe(false);
  });

  it("merges when a folder exists in both places (a rehire)", async () => {
    await syncEmployeeFolder("John Walker", "terminated");
    await putEmployeeNote("John Walker", "old.pdf", Buffer.from("o"), "application/pdf");
    const active = d.files.find((f) => f.name === "Employees - Active")!;
    const dup = d.add("John Walker", "application/vnd.google-apps.folder", [active.id]); // someone also made one by hand
    d.add("Note To Files", "application/vnd.google-apps.folder", [dup.id]);
    const r = await syncEmployeeFolder("John Walker", "active");
    expect(r.action).toBe("merged");
    expect(d.files.filter((f) => !f.trashed && f.name === "John Walker")).toHaveLength(1);
    expect(d.files.filter((f) => !f.trashed && f.name === "Note To Files")).toHaveLength(1);
    expect(d.tree()).toContain("HR & Employee Records/Employees - Active/John Walker/Note To Files/old.pdf");
  });
});
