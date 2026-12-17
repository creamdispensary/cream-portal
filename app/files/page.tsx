import Link from "next/link";
import { cookies } from "next/headers";
import FilesViewSave from "@/components/FilesViewSave";
import FileRowMenu from "@/components/FileRowMenu";
import FilesDnd from "@/components/FilesDnd";
import FilesToolbar from "@/components/FilesToolbar";
import Icon from "@/components/Icon";
import { isAdmin, requireManager } from "@/lib/auth";
import { canSeeDrivePath, driveConfigured, fmtFileSize, isPortalName, fileKind, FILE_KIND_LABEL } from "@/lib/driveCore";
import { driveList, drivePath, browseRoot, type DriveEntry } from "@/lib/drive";

export const dynamic = "force-dynamic";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }) : "—");

export default async function Files({ searchParams }: { searchParams: { f?: string; q?: string; v?: string } }) {
  const me = await requireManager();
  const admin = isAdmin(me);
  if (!driveConfigured()) {
    return <section className="card"><h2><Icon name="folder" size={22} />Files</h2><p>Google Drive is not connected to the portal yet.</p></section>;
  }
  let error = "";
  let path: DriveEntry[] = [];
  let items: DriveEntry[] = [];
  try {
    const root = await browseRoot();
    const wanted = searchParams.f || root;
    const p = await drivePath(wanted);
    if (!p || !p[p.length - 1].isFolder || !canSeeDrivePath(p.slice(1).map((x) => x.name), admin)) {
      error = "That folder could not be found.";
    } else {
      path = p;
      const here = p.slice(1).map((x) => x.name);
      items = (await driveList(wanted)).filter((e) => canSeeDrivePath([...here, e.name], admin));
    }
  } catch (e) {
    error = `Could not reach Google Drive: ${(e as Error).message.slice(0, 200)}`;
  }
  const q = (searchParams.q ?? "").trim().toLowerCase();
  const shown = q ? items.filter((e) => e.name.toLowerCase().includes(q)) : items;
  const cur = path[path.length - 1];
  const view: "list" | "grid" = searchParams.v === "grid" || searchParams.v === "list" ? searchParams.v : cookies().get("fl-view")?.value === "grid" ? "grid" : "list";
  const viewHref = (v: string) => { const sp = new URLSearchParams(); if (cur && path.length > 1) sp.set("f", cur.id); if (searchParams.q) sp.set("q", searchParams.q); sp.set("v", v); return `/files?${sp}`; };
  const folders = shown.filter((e) => e.isFolder);
  const plain = shown.filter((e) => !e.isFolder);
  const card = (e: DriveEntry) => (
    <div className={`fl-row fl-card${e.isFolder ? " fl-cfolder" : ""}`} key={e.id} data-id={e.id} data-folder={e.isFolder ? "1" : "0"} data-locked={isPortalName(e.name) ? "1" : "0"} draggable={!isPortalName(e.name)}>
      <a href={e.isFolder ? `/files?f=${e.id}` : `/api/files/${e.id}`} target={e.isFolder ? undefined : "_blank"} rel="noreferrer" className="fl-clink" draggable={false}>
        <span className={`fl-cico k-${fileKind(e.mimeType, e.name)}`}><Icon name={e.isFolder ? "folder" : "list"} size={e.isFolder ? 22 : 44} />{!e.isFolder && <em>{FILE_KIND_LABEL[fileKind(e.mimeType, e.name)]}</em>}</span>
        <span className="fl-cname"><span className="fl-nm">{e.name}</span>{!e.isFolder && <small>{when(e.modifiedTime)} · {fmtFileSize(e.size)}</small>}</span>
      </a>
      {e.isFolder && e.name === "HR & Employee Records" && <span className="fl-lock"><Icon name="lock" size={12} />Admins only</span>}
      <span className="fl-cmenu"><FileRowMenu id={e.id} name={e.name} isFolder={e.isFolder} locked={isPortalName(e.name)} /></span>
    </div>
  );
  return (
    <section className="card fl" id="fl-root">
      <div className="fl-top">
        <h2><Icon name="folder" size={22} />Files</h2>
        <div className="fl-top-r"><span className="tk-pill">Your Google Drive</span>{cur && <FilesToolbar parentId={cur.id} />}</div>
      </div>
      {error ? <p className="flash err">{error} <Link href="/files">Back to the top folder</Link></p> : (
        <>
          <div className="fl-bar">
            <nav aria-label="Breadcrumb" className="fl-crumb">
              {path.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && <Icon name="right" size={16} />}
                  {i === path.length - 1 ? <b>{i === 0 ? "My Drive" : p.name}</b> : <Link href={i === 0 ? "/files" : `/files?f=${p.id}`} data-id={p.id} data-folder="1" draggable={false}>{i === 0 ? "My Drive" : p.name}</Link>}
                </span>
              ))}
            </nav>
            <div role="group" aria-label="View" className="fl-view">
              <Link href={viewHref("list")} aria-label="List view" aria-current={view === "list"} className={view === "list" ? "on" : ""}><Icon name="list" size={20} /></Link>
              <Link href={viewHref("grid")} aria-label="Icon view" aria-current={view === "grid"} className={view === "grid" ? "on" : ""}><Icon name="grid" size={20} /></Link>
            </div>
            <form className="fl-search" action="/files" method="get">
              {cur && path.length > 1 && <input type="hidden" name="f" value={cur.id} />}
              <Icon name="search" size={18} />
              <input type="search" name="q" defaultValue={searchParams.q ?? ""} placeholder="Search in this folder" aria-label="Search in this folder" />
            </form>
          </div>
          <FilesDnd />
          {searchParams.v && <FilesViewSave view={view} />}
          {view === "grid" ? (
            <div className="fl-grid">
              {shown.length === 0 && <p className="fl-empty">{q ? "Nothing here matches your search." : "This folder is empty."}</p>}
              {folders.length > 0 && <><h3 className="fl-gh">Folders</h3><div className="fl-gfolders">{folders.map(card)}</div></>}
              {plain.length > 0 && <><h3 className="fl-gh">Files</h3><div className="fl-gfiles">{plain.map(card)}</div></>}
            </div>
          ) : (
          <div className="fl-table" role="table" aria-label="Files and folders">
            <div className="fl-row fl-head" role="row">
              <span className="fl-name" role="columnheader">Name</span><span className="fl-owner" role="columnheader">Owner</span><span className="fl-mod" role="columnheader">Last modified</span><span className="fl-size" role="columnheader">File size</span><span className="fl-act" />
            </div>
            {shown.length === 0 && <p className="fl-empty">{q ? "Nothing here matches your search." : "This folder is empty."}</p>}
            {shown.map((e) => (
              <div className="fl-row" role="row" key={e.id} data-id={e.id} data-folder={e.isFolder ? "1" : "0"} data-locked={isPortalName(e.name) ? "1" : "0"} draggable={!isPortalName(e.name)}>
                <span className="fl-name" role="cell">
                  <a href={e.isFolder ? `/files?f=${e.id}` : `/api/files/${e.id}`} target={e.isFolder ? undefined : "_blank"} rel="noreferrer" draggable={false}>
                    <span className={e.isFolder ? "fl-ico fl-folder" : "fl-ico"}><Icon name={e.isFolder ? "folder" : "list"} size={22} /></span>
                    <span className="fl-nm">{e.name}</span>
                  </a>
                  {e.isFolder && e.name === "HR & Employee Records" && <span className="fl-lock"><Icon name="lock" size={12} />Admins only</span>}
                </span>
                <span className="fl-owner" role="cell">{e.owner ?? "—"}</span>
                <span className="fl-mod" role="cell">{when(e.modifiedTime)}</span>
                <span className="fl-size" role="cell">{e.isFolder ? "—" : fmtFileSize(e.size)}</span>
                <span className="fl-act" role="cell">
                  <FileRowMenu id={e.id} name={e.name} isFolder={e.isFolder} locked={isPortalName(e.name)} />
                </span>
              </div>
            ))}
          </div>
          )}
          <p className="fl-foot">{shown.length} item{shown.length === 1 ? "" : "s"}. Drag files or folders onto this page to upload them, or drag a file or folder onto a folder, or onto a folder in the path at the top, to move it. Folders the portal itself uses can't be renamed here.</p>
        </>
      )}
    </section>
  );
}
