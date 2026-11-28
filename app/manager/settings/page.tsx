import Flash from "@/components/Flash";
import { savePayroll } from "../actions";
import { requireAdmin } from "@/lib/auth";
import { getPayrollSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function Settings({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const s = await getPayrollSettings();
  const P = ({ k, label, hint }: { k: keyof typeof s; label: string; hint?: string }) => (
    <div><label>{label} (%)</label><input name={k} type="number" step="0.0001" min="0" defaultValue={+(Number(s[k]) * 100).toFixed(4)} />{hint && <div className="muted">{hint}</div>}</div>
  );
  const N = ({ k, label }: { k: keyof typeof s; label: string }) => (
    <div><label>{label}</label><input name={k} type="number" step="1" min="0" defaultValue={Number(s[k])} /></div>
  );
  return (
    <section className="card">
      <h2>Payroll settings (employer costs)</h2>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <p className="muted">Defaults are 2026 figures for a <strong>new</strong> NJ employer. Replace the NJ rates with the ones on your NJDOL rate notice; these numbers are estimates for budgeting, not payroll filings.</p>
      <form action={savePayroll}>
        <p><label className="inline"><input type="checkbox" name="overtimeEnabled" defaultChecked={s.overtimeEnabled} /> Pay overtime to hourly staff after 40 hours in a Mon-Sun week</label>{" "}
          <input name="otMultiplier" type="number" step="0.05" min="1" defaultValue={s.otMultiplier} style={{ width: 80 }} />x</p>
        <p><label className="inline"><input type="checkbox" name="sickPaid" defaultChecked={s.sickPaid} /> Sick hours are paid (NJ Earned Sick Leave)</label></p>
        <div className="grid2">
          <P k="ssRate" label="Social Security (employer)" /><N k="ssWageBase" label="Social Security wage base ($)" />
          <P k="medicareRate" label="Medicare (employer)" />
          <P k="futaRate" label="FUTA (after state credit)" /><N k="futaWageBase" label="FUTA wage base ($)" />
          <P k="njSuiRate" label="NJ unemployment + Workforce funds" hint="New employer: 2.6825% + 0.1175% = 2.8%" /><N k="njSuiWageBase" label="NJ UI wage base ($)" />
          <P k="njTdiRate" label="NJ temporary disability (employer)" hint="0.1% to 0.75% by experience; new employer 0.5%" /><N k="njTdiWageBase" label="NJ TDI wage base ($)" />
          <P k="workersCompRate" label="Workers' comp (% of payroll)" hint="From your policy; 0 if you'd rather leave it out" />
          <P k="otherRate" label="Other employer cost (% of payroll)" />
        </div>
        <h3 style={{ marginTop: "1.2rem" }}>Jersey City payroll tax</h3>
        <p className="muted">Employer-paid tax on the gross wages of employees who do <strong>not</strong> live in Jersey City (Ordinance 18-133). It is added to each non-resident employee&apos;s employer taxes, using the home zip code entered under Employees. Employees with no zip on file are flagged and not taxed. The city exempts employers whose total payroll is under $2,500 a quarter; this estimate does not apply that exemption.</p>
        <div className="grid2">
          <P k="jcPayrollRate" label="Jersey City payroll tax (% of gross)" />
          <div><label>Zip codes that count as Jersey City</label><input name="jcZips" defaultValue={s.jcZips} /><div className="muted">Separate with commas. Defaults to all Jersey City zips.</div></div>
        </div>
        <p><button>Save settings</button></p>
      </form>
    </section>
  );
}
