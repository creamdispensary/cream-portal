import { redirect } from "next/navigation";
import { login } from "../actions";
import { getCurrentUser } from "@/lib/auth";
import Icon from "@/components/Icon";

export default async function LoginPage({ searchParams }: { searchParams: { error?: string; next?: string } }) {
  const next = searchParams.next && searchParams.next.startsWith("/") && !searchParams.next.startsWith("//") ? searchParams.next : "/";
  if (await getCurrentUser()) redirect(next);
  return (
    <section className="card" style={{ maxWidth: 420, margin: "2rem auto" }}>
      <h2><Icon name="key" size={22} />Welcome back!</h2>
      <p className="muted" style={{ marginTop: 0 }}>Sign in with your work email to clock in and see your schedule.</p>
      {searchParams.error && <div className="msg error">{searchParams.error}</div>}
      <form action={login}>
        <input type="hidden" name="next" value={next} />
        <label htmlFor="email">Work email</label>
        <input id="email" name="email" type="email" required autoFocus autoComplete="username" style={{ width: "100%" }} />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" style={{ width: "100%" }} />
        <p><button type="submit" style={{ width: "100%" }}><Icon name="login" size={20} />Sign in</button></p>
      </form>
      <p className="muted">For your privacy, you'll be signed out automatically after 5 idle minutes.</p>
    </section>
  );
}
