import Link from "next/link";
import Icon from "@/components/Icon";
import { isAdmin, requireManager } from "@/lib/auth";
import { canSeeDrivePath, driveConfigured, fmtFileSize } from "@/lib/driveCore";
import { driveList, drivePath, browseRoot, type DriveEntry } from "@/lib/drive";

export const dynamic = "force-dynamic";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }) : "—");

export default async function Files({ searchParams }: { searchParams: { f?: string; q?: string } }) {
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
  return (
    <section className="card fl">
      <div className="fl-top">
        <h2><Icon name="folder" size={22} />Files</h2>
        <span className="tk-pill">Your CREAM Google Drive</span>
      </div>
      {error ? <p className="flash err">{error} <Link href="/files">Back to the top folder</Link></p> : (
        <>
          <div className="fl-bar">
            <nav aria-label="Breadcrumb" className="fl-crumb">
              {path.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && <Icon name="right" size={16} />}
                  {i === path.length - 1 ? <b>{i === 0 ? "CREAM Portal" : p.name}</b> : <Link href={i === 0 ? "/files" : `/files?f=${p.id}`}>{i === 0 ? "CREAM Portal" : p.name}</Link>}
                </span>
              ))}
            </nav>
            <form className="fl-search" action="/files" method="get">
              {cur && path.length > 1 && <input type="hidden" name="f" value={cur.id} />}
              <Icon name="search" size={18} />
              <input type="search" name="q" defaultValue={searchParams.q ?? ""} placeholder="Search in this folder" aria-label="Search in this folder" />
            </form>
          </div>
          <div className="fl-table" role="table" aria-label="Files and folders">
            <div className="fl-row fl-head" role="row">
              <span className="fl-name" role="columnheader">Name</span><span className="fl-owner" role="columnheader">Owner</span><span className="fl-mod" role="columnheader">Last modified</span><span className="fl-size" role="columnheader">File size</span><span className="fl-act" />
            </div>
            {shown.length === 0 && <p className="fl-empty">{q ? "Nothing here matches your search." : "This folder is empty."}</p>}
            {shown.map((e) => (
              <div className="fl-row" role="row" key={e.id}>
                <span className="fl-name" role="cell">
                  <a href={e.isFolder ? `/files?f=${e.id}` : `/api/files/${e.id}`} target={e.isFolder ? undefined : "_blank"} rel="noreferrer">
                    <span className={e.isFolder ? "fl-ico fl-folder" : "fl-ico"}><Icon name={e.isFolder ? "folder" : "list"} size={22} /></span>
                    <span className="fl-nm">{e.name}</span>
                  </a>
                  {e.isFolder && !path[1] && e.name === "HR & Employee Records" && <span className="fl-lock"><Icon name="lock" size={12} />Admins only</span>}
                </span>
                <span className="fl-owner" role="cell">{e.owner ?? "—"}</span>
                <span className="fl-mod" role="cell">{when(e.modifiedTime)}</span>
                <span className="fl-size" role="cell">{e.isFolder ? "—" : fmtFileSize(e.size)}</span>
                <span className="fl-act" role="cell">
                  <details className="fl-menu">
                    <summary aria-label={`More actions for ${e.name}`}>⋮</summary>
                    <div>
                      <a href={e.isFolder ? `/files?f=${e.id}` : `/api/files/${e.id}`} target={e.isFolder ? undefined : "_blank"} rel="noreferrer"><Icon name="eye" size={16} />Open</a>
                      {!e.isFolder && <a href={`/api/files/${e.id}?dl=1`}><Icon name="download" size={16} />Download</a>}
                    </div>
                  </details>
                </span>
              </div>
            ))}
          </div>
          <p className="fl-foot">{shown.length} item{shown.length === 1 ? "" : "s"}. This is a view of your Google Drive: files are opened and downloaded here, but changes are made in Google Drive itself.</p>
        </>
      )}
    </section>
  );
}
