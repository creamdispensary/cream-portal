import AddressFields from "@/components/AddressFields";
import Flash from "@/components/Flash";
import AvatarUpload from "@/components/AvatarUpload";
import Icon from "@/components/Icon";
import { changePassword, chooseAvatar, removeAvatar, saveProfile } from "@/app/actions";
import { AVATARS, avatarSrc } from "@/lib/avatarList";
import { takenAvatars } from "@/lib/avatars";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ProfilePage({ searchParams }: { searchParams: { error?: string; ok?: string } }) {
  const u = await requireUser();
  const taken = await takenAvatars(u.id); // pictures other active people already have are not offered
  const free = AVATARS.filter((a) => !taken.has(a.slug));
  const mine = avatarSrc(u);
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
      <section className="card" id="avatar" style={{ maxWidth: 640 }}>
        <h2>My picture</h2>
        <p className="muted">Shown in a circle next to your welcome on the home page. Pick one below or upload your own. Each built-in picture can belong to only one person, so ones already taken are not shown.</p>
        <div className="av-now">
          <span className="av-round">{mine ? <img src={mine} alt="Your picture" /> : <Icon name="star" size={30} />}</span>
          <div>{mine ? <b>Your current picture</b> : <b>No picture yet, so the star is shown</b>}
            {mine && <form action={removeAvatar}><button className="ghost" style={{ marginTop: ".3rem" }}>Remove my picture (go back to the star)</button></form>}
          </div>
        </div>
        <AvatarUpload />
        <h4 style={{ margin: "1rem 0 .4rem" }}>Or pick one ({free.length} available)</h4>
        {free.length === 0 ? <p className="muted">All the built-in pictures are taken right now.</p> : (
          <form action={chooseAvatar} className="av-grid">
            {free.map((a) => (
              <button key={a.slug} name="slug" value={a.slug} className="av-pick" title={a.label}>
                <img src={`/avatars/${a.slug}.jpg`} alt={a.label} loading="lazy" /><span>{a.label}</span>
              </button>
            ))}
          </form>
        )}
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
