import AddressFields from "@/components/AddressFields";
import Flash from "@/components/Flash";
import { changePassword, saveProfile } from "@/app/actions";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ProfilePage({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const u = await requireUser();
  return (
    <>
      <section className="card" style={{ maxWidth: 640 }}>
        <h2>My profile</h2>
        <Flash error={searchParams.error} ok={searchParams.ok} />
        <p className="muted">{u.name}. You can update your contact details here. Your name, job title, pay and access are managed by your managers.</p>
        <form action={saveProfile}>
          <label htmlFor="em">Email</label>
          <input id="em" name="email" type="email" defaultValue={u.email} required autoComplete="email" />
          <div className="muted">Used to sign in and to email you about your time-off requests.</div>
          <h4 style={{ margin: ".8rem 0 .2rem" }}>Phone &amp; home address</h4>
          <AddressFields u={u} />
          <label htmlFor="cp" style={{ marginTop: ".6rem" }}>Current password (only needed if you change your email)</label>
          <input id="cp" name="current" type="password" autoComplete="current-password" />
          <p><button>Save profile</button> <a className="btn ghost" href="/">Cancel</a></p>
        </form>
      </section>
      <section className="card" id="pw" style={{ maxWidth: 640 }}>
        <h2>Change password</h2>
        <form action={changePassword}>
          <label htmlFor="c">Current password</label><input id="c" type="password" name="current" required autoComplete="current-password" />
          <label htmlFor="n">New password (at least 8 characters)</label><input id="n" type="password" name="next" required minLength={8} autoComplete="new-password" />
          <label htmlFor="a">Type the new password again</label><input id="a" type="password" name="again" required minLength={8} autoComplete="new-password" />
          <p><button>Change password</button></p>
        </form>
      </section>
    </>
  );
}
