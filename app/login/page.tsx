import { redirect } from "next/navigation";
import { login } from "../actions";
import { getCurrentUser } from "@/lib/auth";

export default async function LoginPage({ searchParams }: { searchParams: { error?: string } }) {
  if (await getCurrentUser()) redirect("/");
  return (
    <section className="card" style={{ maxWidth: 420, margin: "2rem auto" }}>
      <h2>Staff sign in</h2>
      {searchParams.error && <div className="msg error">{searchParams.error}</div>}
      <form action={login}>
        <label htmlFor="email">Work email</label>
        <input id="email" name="email" type="email" required autoFocus autoComplete="username" style={{ width: "100%" }} />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" style={{ width: "100%" }} />
        <p><button type="submit">Sign in</button></p>
      </form>
      <p className="muted">You'll be signed out automatically after 5 idle minutes.</p>
    </section>
  );
}
