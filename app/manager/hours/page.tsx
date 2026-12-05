import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { money } from "@/lib/payroll";
import { buildReport } from "@/lib/reports";
import { fmtDateLong, fmtHours, isValidDate, payPeriodFor, shiftPayPeriod, todayNY } from "@/lib/time";
import Flash from "@/components/Flash";

export const dynamic = "force-dynamic";

export default async function Hours({ searchParams }: { searchParams: { start?: string; end?: string } }) {
  await requireAdmin();
  const today = todayNY();
  const cur = payPeriodFor(today);
  const valid = searchParams.start && searchParams.end && isValidDate(searchParams.start) && isValidDate(searchParams.end) && searchParams.start <= searchParams.end;
  const range = valid ? { start: searchParams.start!, end: searchParams.end! } : cur;
  const isPeriod = payPeriodFor(range.start).start === range.start && payPeriodFor(range.start).end === range.end;
  const prev = shiftPayPeriod(payPeriodFor(range.start), -1);
  const next = shiftPayPeriod(payPeriodFor(range.start), 1);
  const r = await buildReport(range);
  const qs = (x: { start: string; end: string }) => `?start=${x.start}&end=${x.end}`;
  const noRates = r.rows.some((x) => x.payRateCents === 0 && x.pay.workedMin > 0);
  return (
    <>
      <section className="card">
        <h2>{isPeriod ? "Pay period" : "Custom range"}: {fmtDateLong(range.start)} to {fmtDateLong(range.end)}</h2>
        <div className="row">
          <Link className="btn ghost" href={`/manager/hours${qs(prev)}`}>‹ Previous pay period</Link>
          <Link className="btn ghost" href={`/manager/hours${qs(cur)}`}>Current pay period</Link>
          <Link className="btn ghost" href={`/manager/hours${qs(next)}`}>Next ›</Link>
          <a className="btn gold" href={`/manager/hours/export${qs(range)}`}>Download CSV</a>
          <a className="btn gold" href={`/manager/export/excel${qs(range)}`} title="First tab, Payroll Summary: each employee's hours worked, PTO, sick and total for this period. The other tabs hold all the data.">Download Excel (this period)</a>
        </div>
        <form className="row" style={{ marginTop: ".8rem" }}>
          <div><label htmlFor="s">From</label><input id="s" name="start" type="date" defaultValue={range.start} required /></div>
          <div><label htmlFor="e">To</label><input id="e" name="end" type="date" defaultValue={range.end} required /></div>
          <button>Calculate range</button>
        </form>
      </section>
      <section className="card">
        {r.totals.unknownZip.length > 0 && <Flash error={`No home zip code on file for: ${r.totals.unknownZip.join(", ")}. Jersey City payroll tax is not applied to them until an address is added under Employees.`} />}
        {noRates && <Flash error="Some employees have hours but no pay rate. Set rates under Employees so labor cost is accurate." />}
        <table>
          <thead><tr><th>Employee</th><th className="num">Hours</th><th className="num">OT hrs</th><th className="num">Sick hrs</th><th className="num">PTO hrs</th><th className="num">Total paid hrs</th><th className="num">Gross pay</th><th className="num">Employer taxes</th><th className="num">JC payroll tax</th><th className="num">Total labor</th></tr></thead>
          <tbody>
            {r.rows.map((x) => (
              <tr key={x.userId}>
                <td>{x.name}<div className="muted">{x.payType === "SALARY" ? `Salary ${money(x.payRateCents)}/yr` : `${money(x.payRateCents)}/hr`}</div></td>
                <td className="num">{fmtHours(x.pay.workedMin)}</td>
                <td className="num">{fmtHours(x.pay.otMin)}</td>
                <td className="num">{x.pay.sickHours.toFixed(2)}</td>
                <td className="num">{x.pay.ptoHours.toFixed(2)}</td>
                <td className="num"><b>{(x.pay.workedMin / 60 + x.pay.sickHours + x.pay.ptoHours).toFixed(2)}</b></td>
                <td className="num">{money(x.pay.grossCents)}</td>
                <td className="num" title={`SS ${money(x.taxes.socialSecurity)} · Medicare ${money(x.taxes.medicare)} · FUTA ${money(x.taxes.futa)} · NJ UI/WF ${money(x.taxes.njSui)} · NJ TDI ${money(x.taxes.njTdi)} · JC payroll ${money(x.taxes.jcPayroll)}`}>{money(x.taxes.total)}</td>
                <td className="num" title={x.jc === "resident" ? "Jersey City resident: exempt" : x.jc === "unknown" ? "No zip on file" : `Zip ${x.zip}: non-resident`}>{x.jc === "nonresident" ? money(x.taxes.jcPayroll) : x.jc === "resident" ? "Resident" : "No zip"}</td>
                <td className="num">{money(x.laborCents)}</td>
              </tr>
            ))}
            <tr className="total"><td>Total</td><td className="num">{fmtHours(r.totals.workedMin)}</td><td className="num">{fmtHours(r.totals.otMin)}</td><td className="num">{r.totals.sickHours.toFixed(2)}</td><td className="num">{r.totals.ptoHours.toFixed(2)}</td><td className="num">{(r.totals.workedMin / 60 + r.totals.sickHours + r.totals.ptoHours).toFixed(2)}</td><td className="num">{money(r.totals.grossCents)}</td><td className="num">{money(r.totals.taxCents)}</td><td className="num">{money(r.totals.jcCents)}</td><td className="num">{money(r.totals.laborCents)}</td></tr>
          </tbody>
        </table>
        <p className="muted">Estimate. Employer taxes: Social Security 6.2%, Medicare 1.45%, FUTA, NJ unemployment/workforce, NJ temporary disability, and Jersey City payroll tax (1% of gross for employees whose home zip is outside Jersey City; it is included in the employer taxes total) (rates on Payroll Settings; hover a tax figure for the breakdown). Hourly overtime is 1.5x over 40 hours per Mon-Sun week. Salary is annual ÷ 26 per pay period. Not a substitute for your payroll provider or accountant.</p>
      </section>
    </>
  );
}
