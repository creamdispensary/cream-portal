import AddressFields from "@/components/AddressFields";
import Flash from "@/components/Flash";
import ConfirmButton from "@/components/ConfirmButton";
import { saveUser, syncDriveFolders, terminateUser } from "../../manager/actions";
import { isAdmin, requireManager } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { money } from "@/lib/payroll";

export const dynamic = "force-dynamic";

function UserFields({ u, admin }: { admin: boolean; u?: Awaited<ReturnType<typeof prisma.user.findMany>>[number] }) {
  return (
    <>
      {u && <input type="hidden" name="id" value={u.id} />}
      <div className="grid2">
        <div><label>Name</label><input name="name" defaultValue={u?.name} required /></div>
        <div><label>Email (used for logins and notifications)</label><input name="email" type="email" defaultValue={u?.email} required /></div>
        <div><label>Name on the schedule PDF</label><input name="scheduleName" defaultValue={u?.scheduleName ?? ""} placeholder="e.g. John W." /></div>
        <div><label>Job title</label><input name="jobTitle" defaultValue={u?.jobTitle} placeholder="BudTend. / Security / Manager" /></div>
        {!admin && <div><label>Access</label><select disabled defaultValue={u?.role ?? "EMPLOYEE"}><option value="EMPLOYEE">Employee</option><option value="MANAGER">Manager (full visibility)</option><option value="ADMIN">Admin manager</option></select><span className="muted">Only an admin can change access.</span></div>}
        {admin && <div><label>Access</label>
          <select name="role" defaultValue={u?.role ?? "EMPLOYEE"}>
            <option value="EMPLOYEE">Employee</option><option value="MANAGER">Manager (full visibility)</option><option value="ADMIN">Admin manager (approves requests)</option>
          </select></div>}
        <div><label>Status</label>
          <select name="employmentType" defaultValue={u?.employmentType ?? "FULL_TIME"}>
            <option value="FULL_TIME">Full time</option><option value="PART_TIME">Part time</option>
          </select></div>
        <div><label>Pay type</label><select name="payType" defaultValue={u?.payType ?? "HOURLY"}><option value="HOURLY">Hourly</option><option value="SALARY">Salary</option></select></div>
        {admin && <div><label>{u?.payType === "SALARY" ? "Annual salary ($)" : "Hourly rate ($) / annual salary if salaried"}</label><input name="pay" inputMode="decimal" defaultValue={u ? (u.payRateCents / 100).toFixed(2) : "0.00"} required /></div>}
        <div><label>{u ? "New password (leave blank to keep)" : "Temporary password"}</label><input name="password" type="password" autoComplete="new-password" required={!u} minLength={8} /></div>
      </div>
      <h4 style={{ margin: ".8rem 0 .2rem" }}>Phone &amp; home address</h4>
      <AddressFields u={u} />
      {admin && <p><label className="inline"><input type="checkbox" name="ptoEnabled" defaultChecked={u?.ptoEnabled} /> PTO enabled (they can mark requested days as PTO)</label></p>}
      <p><label className="inline"><input type="checkbox" name="canEditEvents" defaultChecked={u?.canEditEvents} /> Can add and edit calendar events</label></p>
      {admin && <p><label className="inline"><input type="checkbox" name="active" defaultChecked={u ? u.active : true} /> Active (can sign in)</label></p>}
      <p style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button>{u ? "Save" : "Create employee"}</button>
        {u && u.active && <ConfirmButton form={`terminate-${u.id}`} message={`Terminate ${u.name}? They will no longer be able to sign in, and their Google Drive folder moves to "Employees - Terminated". Their hours and pay history stay in the reports.`}>Terminate employee</ConfirmButton>}
      </p>
    </>
  );
}

export default async function Employees({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const me = await requireManager();
  const admin = isAdmin(me);
  const all = await prisma.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  const users = all.filter((u) => u.active);
  const former = all.filter((u) => !u.active);
  const row = (u: (typeof all)[number]) => (
    <details className="edit" key={u.id}>
      <summary>{u.name} · {u.employmentType === "PART_TIME" ? "Part time" : "Full time"} · {u.jobTitle || "no title"} · {u.role === "ADMIN" ? "Admin" : u.role === "MANAGER" ? "Manager" : "Employee"} {admin ? ` · ${u.payType === "SALARY" ? `${money(u.payRateCents)}/yr` : `${money(u.payRateCents)}/hr`}` : ""}{u.active ? "" : " · INACTIVE"}</summary>
      {!admin && u.role === "ADMIN" ? <p className="muted">Only an admin can edit an admin account.</p> : <form action={saveUser}><UserFields u={u} admin={admin} /></form>}
      {u.active && <form id={`terminate-${u.id}`} action={terminateUser}><input type="hidden" name="id" value={u.id} /></form>}
    </details>
  );
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2>Users</h2>
        <form action={syncDriveFolders} style={{ marginBottom: ".6rem" }}>
          <button className="ghost" title='Makes sure every active employee has a folder under "HR & Employee Records > Employees - Active", and moves terminated employees to "Employees - Terminated"'>Sync Drive folders</button>
        </form>
        {users.map(row)}
      </section>
      {former.length > 0 && (
        <section className="card">
          <h2>Former employees</h2>
          <p className="muted">Terminated or inactive. An admin can turn "Active" back on to restore someone; their Drive folder then moves back to "Employees - Active".</p>
          {former.map(row)}
        </section>
      )}
      <section className="card"><h2>Add employee</h2><form action={saveUser}><UserFields admin={admin} /></form></section>
    </>
  );
}
