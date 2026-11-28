type C = { phone?: string; addrLine1?: string; addrLine2?: string; addrCity?: string; addrState?: string; addrZip?: string } | null | undefined;

/** Phone + full home address. Used on the Employees form and on the employee's own profile. */
export default function AddressFields({ u }: { u?: C }) {
  return (
    <>
      <div className="grid2">
        <div><label>Phone number</label><input name="phone" type="tel" defaultValue={u?.phone ?? ""} placeholder="(201) 555-0123" /></div>
        <div />
        <div><label>Street address</label><input name="addrLine1" defaultValue={u?.addrLine1 ?? ""} autoComplete="address-line1" /></div>
        <div><label>Apt / unit</label><input name="addrLine2" defaultValue={u?.addrLine2 ?? ""} autoComplete="address-line2" /></div>
        <div><label>City</label><input name="addrCity" defaultValue={u?.addrCity ?? ""} autoComplete="address-level2" /></div>
        <div className="row">
          <div><label>State</label><input name="addrState" defaultValue={u?.addrState ?? ""} maxLength={2} style={{ width: 70 }} placeholder="NJ" autoComplete="address-level1" /></div>
          <div><label>Zip code</label><input name="addrZip" defaultValue={u?.addrZip ?? ""} maxLength={10} style={{ width: 120 }} placeholder="07302" inputMode="numeric" autoComplete="postal-code" /></div>
        </div>
      </div>
    </>
  );
}
