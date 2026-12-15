"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";

export default function FileRowMenu({ id, name, isFolder, locked }: { id: string; name: string; isFolder: boolean; locked: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);
  const [mv, setMv] = useState<{ path: { id: string; name: string }[]; folders: { id: string; name: string }[] } | null>(null);
  const [mvErr, setMvErr] = useState("");
  const mvDlg = useRef<HTMLDialogElement>(null);
  const delDlg = useRef<HTMLDialogElement>(null);
  async function browse(parent: string) {
    setMvErr("");
    const r = await fetch(`/api/files/folders?parent=${encodeURIComponent(parent)}`).catch(() => null);
    if (r?.ok) setMv(await r.json()); else setMvErr(((await r?.text()) || "Could not load folders.").slice(0, 160));
  }
  async function moveHere() {
    if (!mv) return;
    setBusy(true); setMvErr("");
    const r = await fetch(`/api/files/${id}/move`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: mv.path[mv.path.length - 1].id }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) { mvDlg.current?.close(); router.refresh(); } else setMvErr(((await r?.text()) || "Could not move.").slice(0, 200));
  }
  async function del() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/files/${id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (r?.ok) { delDlg.current?.close(); router.refresh(); } else setErr(((await r?.text()) || "Could not delete.").slice(0, 200));
  }
  const href = isFolder ? `/files?f=${id}` : `/api/files/${id}`;
  async function rename(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    if (!next || next === name) { dlg.current?.close(); return; }
    setBusy(true); setErr("");
    const r = await fetch(`/api/files/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: next }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) { dlg.current?.close(); router.refresh(); } else setErr(((await r?.text()) || "Could not rename.").slice(0, 200));
  }
  return (
    <span className="fl-menu" ref={box}>
      <button type="button" className="fl-dots" aria-label={`More actions for ${name}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>⋮</button>
      {open && (
        <div className="fl-pop" role="menu">
          <a role="menuitem" href={href} target={isFolder ? undefined : "_blank"} rel="noreferrer"><Icon name="eye" size={16} />Open</a>
          {!isFolder && <a role="menuitem" href={`/api/files/${id}?dl=1`}><Icon name="download" size={16} />Download</a>}
          {!locked && <button type="button" role="menuitem" onClick={() => { setOpen(false); setErr(""); dlg.current?.showModal(); }}><Icon name="pencil" size={16} />Rename</button>}
          {!locked && <button type="button" role="menuitem" onClick={() => { setOpen(false); setMv(null); void browse("root"); mvDlg.current?.showModal(); }}><Icon name="folder" size={16} />Move to…</button>}
          {!locked && <button type="button" role="menuitem" onClick={() => { setOpen(false); setErr(""); delDlg.current?.showModal(); }}><Icon name="trash" size={16} />Delete</button>}
        </div>
      )}
      <dialog ref={dlg} className="fl-dlg" onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
        <form onSubmit={rename}>
          <h3>Rename</h3>
          <input name="name" defaultValue={name} required maxLength={200} autoFocus aria-label="New name" onFocus={(e) => e.currentTarget.select()} />
          {err && <p className="flash err">{err}</p>}
          <div className="fl-dlg-b"><button type="button" onClick={() => dlg.current?.close()}>Cancel</button><button type="submit" className="gold" disabled={busy}>{busy ? "Saving…" : "OK"}</button></div>
        </form>
      </dialog>
      <dialog ref={mvDlg} className="fl-dlg" onClick={(e) => e.target === mvDlg.current && mvDlg.current?.close()}>
        <h3>Move “{name}”</h3>
        {mv && <p className="fl-mv-path">{mv.path.map((p, i) => (<span key={p.id}>{i > 0 && " › "}<button type="button" className="fl-link" onClick={() => browse(p.id)}>{p.name}</button></span>))}</p>}
        <ul className="fl-mv-list">
          {mv?.folders.filter((f) => f.id !== id).map((f) => (<li key={f.id}><button type="button" onClick={() => browse(f.id)}><Icon name="folder" size={18} />{f.name}</button></li>))}
          {mv && mv.folders.filter((f) => f.id !== id).length === 0 && <li className="fl-empty">No folders here.</li>}
          {!mv && !mvErr && <li className="fl-empty">Loading…</li>}
        </ul>
        {mvErr && <p className="flash err">{mvErr}</p>}
        <div className="fl-dlg-b"><button type="button" onClick={() => mvDlg.current?.close()}>Cancel</button><button type="button" className="gold" disabled={busy || !mv} onClick={moveHere}>{busy ? "Moving…" : "Move here"}</button></div>
      </dialog>
      <dialog ref={delDlg} className="fl-dlg" onClick={(e) => e.target === delDlg.current && delDlg.current?.close()}>
        <h3>Move to trash?</h3>
        <p>“{name}”{isFolder ? " and everything inside it" : ""} will go to the trash in Google Drive. You can restore it there for 30 days.</p>
        {err && <p className="flash err">{err}</p>}
        <div className="fl-dlg-b"><button type="button" onClick={() => delDlg.current?.close()}>Cancel</button><button type="button" className="gold" style={{ background: "#c92a27", color: "#fff" }} disabled={busy} onClick={del}>{busy ? "Deleting…" : "Delete"}</button></div>
      </dialog>
    </span>
  );
}
