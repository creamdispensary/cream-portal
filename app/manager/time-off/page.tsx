import TimeOffQueue from "@/components/TimeOffQueue";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { cancelDecided } from "../actions";
import { getCurrentUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { describeShifts } from "@/lib/shifts";
import { fmtDateLong, fmtDateTime, todayNY } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function TimeOff({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const me = (await getCurrentUser())!;
  const all = await prisma.timeOffRequest.findMany({ include: { user: true, days: { orderBy: { date: "asc" } } }, orderBy: { submittedAt: "desc" }, take: 100 });
  const admin = isAdmin(me);
  const today = todayNY();
  const decided = all.filter((r) => r.status !== "PENDING");
  const days = (r: (typeof all)[number]) => r.days.map((d) => `${fmtDateLong(d.date)} · ${describeShifts(d.shift)}${r.user.ptoEnabled ? (d.usePto ? " · PTO" : " · no PTO") : ""}${d.note ? ` (${d.note})` : ""}`);

  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <TimeOffQueue me={me} returnTo="/manager/time-off" />
      <section className="card">
        <h2>Decided</h2>
        <table>
          <thead><tr><th>Employee</th><th>Days</th><th>Status</th><th>Reason</th><th>Decision</th><th></th></tr></thead>
          <tbody>
            {decided.map((r) => (
              <tr key={r.id}><td>{r.user.name}</td><td>{days(r).map((x) => <div key={x}>{x}</div>)}</td>
                <td><span className={`badge ${r.status}`}>{r.status}</span></td><td>{r.reason}</td>
                <td>{r.decidedByName}{r.decidedAt && <div className="muted">{fmtDateTime(r.decidedAt)}</div>}{r.managerComments && <div>{r.managerComments}</div>}</td>
                <td>{admin && r.status === "APPROVED" && r.days.some((d) => d.date >= today) && (
                  <form action={cancelDecided}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="returnTo" value="/manager/time-off" />
                    <ConfirmButton className="ghost" message={`Are you sure? This cancels ${r.user.name}'s approved time off and notifies them by popup and email.`}>Cancel</ConfirmButton></form>)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
