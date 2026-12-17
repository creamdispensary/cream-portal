import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { gateSettings, requestContext } from "@/lib/clockGate";
import { decideClockIn } from "@/lib/clockGateCore";
import { fmtDateTime } from "@/lib/time";
import { addStoreConnection, authorizeDevice, removeStoreConnection, revokeDevice, setClockGate } from "../../manager/actions";

export const dynamic = "force-dynamic";
const show = (ip: string) => ip.replace(/^v6:/, "") + (ip.startsWith("v6:") ? "::/64" : "");

export default async function ClockLocation({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  await requireAdmin();
  const s = await gateSettings();
  const { ip, device } = await requestContext();
  const devices = await prisma.clockDevice.findMany({ orderBy: { createdAt: "asc" } });
  const here = decideClockIn({ enforce: true, storeIps: s.storeIps, ip, deviceOk: Boolean(device) });
  return (
    <>
      <Flash error={searchParams.error} ok={searchParams.ok} />
      <section className="card">
        <h2>Clock-in location</h2>
        <p className="muted">When this is ON, staff can only <b>clock in and clock out</b> from the store: on the store&apos;s internet connection (store Wi-Fi), or on a computer or tablet you have authorized below. If someone ever leaves without clocking out, a manager can fix their time on Time Cards &amp; Sick.</p>
        <p><span className={`badge ${s.enforce ? "APPROVED" : "DENIED"}`}>{s.enforce ? "ON: clocking in and out is limited to the store" : "OFF: staff can clock in and out from anywhere"}</span></p>
        <div className="row">
          {s.enforce ? (
            <form action={setClockGate}><input type="hidden" name="on" value="0" /><button className="danger">Switch OFF (allow clock in and out from anywhere)</button></form>
          ) : (
            <form action={setClockGate}><input type="hidden" name="on" value="1" /><button>Switch ON</button></form>
          )}
        </div>
        <p className="muted" style={{ marginTop: ".8rem" }}>If staff at the store ever get blocked (for example the store&apos;s internet address changed), switch this OFF here, then fix the connection below and switch it back ON. Nothing else is affected.</p>
      </section>

      <section className="card">
        <h2>1. Store connection (internet address)</h2>
        <p>This computer&apos;s connection right now: <b>{ip ? show(ip) : "unknown"}</b> {ip && (s.storeIps.includes(ip) ? <span className="badge APPROVED">is a store connection</span> : <span className="badge DENIED">is not a store connection</span>)}</p>
        <p className="muted">Do this once, <b>while you are at the store, on the store&apos;s Wi-Fi or network</b>. If the store has more than one internet connection, or staff are sometimes blocked at the store, repeat it to add another.</p>
        <div className="row">
          <form action={addStoreConnection}><input type="hidden" name="turnOn" value="1" /><button>Use this connection and switch ON</button></form>
          <form action={addStoreConnection}><button className="ghost">Just add this connection</button></form>
        </div>
        <table style={{ marginTop: ".8rem" }}>
          <thead><tr><th>Store connections</th><th /></tr></thead>
          <tbody>
            {s.storeIps.length === 0 && <tr><td colSpan={2} className="muted">None yet.</td></tr>}
            {s.storeIps.map((x) => (
              <tr key={x}><td>{show(x)}</td><td><form action={removeStoreConnection}><input type="hidden" name="ip" value={x} /><button className="ghost">Remove</button></form></td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>2. Authorized store devices</h2>
        <p className="muted">A device you authorize here can clock in and out even if the store&apos;s internet address changes. Sign in as an Admin <b>on the store computer</b>, name it, and tap the button. If someone clears that browser&apos;s data, authorize it again.</p>
        <form action={authorizeDevice} className="row">
          <div><label htmlFor="dn">Name for this device</label><input id="dn" name="name" placeholder="Front counter computer" required maxLength={60} /></div>
          <button>Authorize this device</button>
        </form>
        <table style={{ marginTop: ".8rem" }}>
          <thead><tr><th>Device</th><th>Authorized</th><th /></tr></thead>
          <tbody>
            {devices.length === 0 && <tr><td colSpan={3} className="muted">None yet.</td></tr>}
            {devices.map((d) => (
              <tr key={d.id}><td>{d.name}{device?.id === d.id ? <span className="badge APPROVED" style={{ marginLeft: ".5rem" }}>this device</span> : null}</td><td>{fmtDateTime(d.createdAt)} by {d.createdBy}</td>
                <td><form action={revokeDevice}><input type="hidden" name="id" value={d.id} /><ConfirmButton message={`Remove "${d.name}"? It will no longer be able to clock in by itself.`} className="ghost">Remove</ConfirmButton></form></td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Would clocking in and out work from here?</h2>
        <p>{!s.enforce ? "The limit is OFF, so yes, from anywhere." : here.allowed ? `Yes (${here.why === "store-device" ? "this is an authorized store device" : "this is a store connection"}).` : "No. This connection and device are not recognised as the store."}</p>
      </section>
    </>
  );
}
