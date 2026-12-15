"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";

type Job = { key: number; label: string; pct: number; state: "wait" | "up" | "done" | "err"; msg?: string };
type Item = { file: File; dir: string[] };

const MAX = 150 * 1024 * 1024;

async function walk(entry: any, dir: string[], out: Item[]): Promise<void> {
  if (entry.isFile) {
    const file: File = await new Promise((res, rej) => entry.file(res, rej));
    out.push({ file, dir });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    const kids: any[] = [];
    for (;;) {
      const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      kids.push(...batch);
    }
    for (const k of kids) await walk(k, [...dir, entry.name], out);
  }
}

export default function FilesToolbar({ parentId }: { parentId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [drag, setDrag] = useState(false);
  const [folderErr, setFolderErr] = useState("");
  const fileIn = useRef<HTMLInputElement>(null);
  const dirIn = useRef<HTMLInputElement>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const counter = useRef(0);
  const busy = useRef(false);
  const queue = useRef<{ job: number; item: Item }[]>([]);
  const parent = useRef(parentId);
  parent.current = parentId;

  const patch = (key: number, p: Partial<Job>) => setJobs((j) => j.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function makeFolder(par: string, name: string): Promise<string> {
    const r = await fetch("/api/files/folder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ parent: par, name }) });
    if (!r.ok) throw new Error(await r.text());
    return ((await r.json()) as { id: string }).id;
  }
  function sendFile(par: string, file: File, key: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("POST", `/api/files/upload?parent=${encodeURIComponent(par)}&name=${encodeURIComponent(file.name)}`);
      x.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      x.upload.onprogress = (e) => e.lengthComputable && patch(key, { pct: Math.round((e.loaded / e.total) * 100) });
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(x.responseText || `Error ${x.status}`)));
      x.onerror = () => reject(new Error("Connection lost"));
      x.send(file);
    });
  }

  async function pump() {
    if (busy.current) return;
    busy.current = true;
    const folderIds = new Map<string, string>();
    while (queue.current.length) {
      const { job, item } = queue.current.shift()!;
      patch(job, { state: "up" });
      try {
        const par = parent.current;
        let target = par;
        for (let i = 0; i < item.dir.length; i++) {
          const key = `${par}/${item.dir.slice(0, i + 1).join("/")}`;
          if (!folderIds.has(key)) folderIds.set(key, await makeFolder(target, item.dir[i]));
          target = folderIds.get(key)!;
        }
        await sendFile(target, item.file, job);
        patch(job, { state: "done", pct: 100 });
      } catch (e) {
        patch(job, { state: "err", msg: (e as Error).message.slice(0, 160) });
      }
    }
    busy.current = false;
    router.refresh();
  }

  function add(items: Item[]) {
    if (!items.length) return;
    const fresh: Job[] = items.map((it) => ({ key: ++counter.current, label: [...it.dir, it.file.name].join("/"), pct: 0, state: it.file.size > MAX ? "err" : "wait", msg: it.file.size > MAX ? "Over 150 MB. Add this one in Google Drive directly." : undefined }));
    setJobs((j) => [...j, ...fresh]);
    items.forEach((it, i) => fresh[i].state === "wait" && queue.current.push({ job: fresh[i].key, item: it }));
    void pump();
  }

  useEffect(() => {
    const el = document.getElementById("fl-root");
    if (!el) return;
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); setDrag(true); } };
    const leave = (e: DragEvent) => { if (e.target === el || !el.contains(e.relatedTarget as Node)) setDrag(false); };
    const drop = async (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      setDrag(false);
      const out: Item[] = [];
      const entries = [...e.dataTransfer.items].map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean);
      if (entries.length) for (const en of entries) await walk(en, [], out);
      else [...e.dataTransfer.files].forEach((f) => out.push({ file: f, dir: [] }));
      add(out);
    };
    el.addEventListener("dragover", over); el.addEventListener("dragleave", leave); el.addEventListener("drop", drop);
    return () => { el.removeEventListener("dragover", over); el.removeEventListener("dragleave", leave); el.removeEventListener("drop", drop); };
  });
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".fl-new")) setOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);

  async function submitFolder(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    try { await makeFolder(parentId, name); dlg.current?.close(); setFolderErr(""); router.refresh(); } catch (err) { setFolderErr((err as Error).message.slice(0, 200)); }
  }

  const active = jobs.filter((j) => j.state === "wait" || j.state === "up").length;
  return (
    <>
      <div className="fl-new">
        <button type="button" className="fl-newbtn" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="plus" size={20} />New</button>
        {open && (
          <div className="fl-newmenu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setOpen(false); setFolderErr(""); dlg.current?.showModal(); }}><Icon name="folder" size={18} />New folder</button>
            <button type="button" role="menuitem" onClick={() => { setOpen(false); fileIn.current?.click(); }}><Icon name="upload" size={18} />File upload</button>
            <button type="button" role="menuitem" onClick={() => { setOpen(false); dirIn.current?.click(); }}><Icon name="upload" size={18} />Folder upload</button>
          </div>
        )}
      </div>
      <input ref={fileIn} type="file" multiple hidden onChange={(e) => { add([...(e.target.files ?? [])].map((f) => ({ file: f, dir: [] }))); e.target.value = ""; }} />
      <input ref={dirIn} type="file" hidden {...({ webkitdirectory: "", directory: "" } as any)} onChange={(e) => {
        add([...(e.target.files ?? [])].map((f) => { const parts = ((f as any).webkitRelativePath || f.name).split("/"); return { file: f, dir: parts.slice(0, -1) }; }));
        e.target.value = "";
      }} />
      <dialog ref={dlg} className="fl-dlg" onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
        <form onSubmit={submitFolder}>
          <h3>New folder</h3>
          <input name="name" defaultValue="Untitled folder" autoFocus required maxLength={200} aria-label="Folder name" onFocus={(e) => e.currentTarget.select()} />
          {folderErr && <p className="flash err">{folderErr}</p>}
          <div className="fl-dlg-b"><button type="button" onClick={() => dlg.current?.close()}>Cancel</button><button type="submit" className="gold">Create</button></div>
        </form>
      </dialog>
      {drag && <div className="fl-drop"><Icon name="upload" size={36} /><b>Drop files or folders to upload here</b></div>}
      {jobs.length > 0 && (
        <aside className="fl-up" aria-live="polite">
          <header><b>{active ? `Uploading ${active} item${active === 1 ? "" : "s"}` : "Uploads finished"}</b><button type="button" aria-label="Close" onClick={() => setJobs([])}><Icon name="x" size={16} /></button></header>
          <ul>{jobs.map((j) => (
            <li key={j.key}><span className="fl-up-n">{j.label}</span>
              <span className={`fl-up-s ${j.state}`}>{j.state === "done" ? "Done" : j.state === "err" ? j.msg : j.state === "up" ? `${j.pct}%` : "Waiting"}</span></li>
          ))}</ul>
        </aside>
      )}
    </>
  );
}
