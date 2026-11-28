import type { Metadata } from "next";
import Link from "next/link";
import { Montserrat, Poppins } from "next/font/google";
import "./globals.css";

const montserrat = Montserrat({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-montserrat", display: "swap" });
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-poppins", display: "swap" });
import IdleLogout from "@/components/IdleLogout";
import { logout } from "./actions";
import { getCurrentUser, isManager } from "@/lib/auth";

export const metadata: Metadata = { title: "CREAM Staff Portal", description: "Time clock, time off, and calendar" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="en" className={`${montserrat.variable} ${poppins.variable}`}>
      <body>
        <header className="top">
          <Link href="/" className="brand" aria-label="CREAM home"><img src="/cream-logo.png" alt="Cream" /></Link>
          <nav>
            <Link href="/">Dashboard</Link>
            {user && isManager(user) && <Link href="/manager">Manager</Link>}
          </nav>
          <div className="who">
            {user ? (
              <>
                <Link href="/account/profile" className="who-link">My profile</Link>
                <span>{user.name} · {user.role === "ADMIN" ? "Admin" : user.role === "MANAGER" ? "Manager" : "Staff"}</span>
                <form action={logout}><button className="gold" style={{ padding: ".3rem .8rem", fontSize: ".9rem" }}>Sign out</button></form>
              </>
            ) : (
              <Link href="/login" className="btn gold" style={{ padding: ".3rem .8rem" }}>Staff sign in</Link>
            )}
          </div>
        </header>
        {user && <IdleLogout />}
        <main>{children}</main>
      </body>
    </html>
  );
}
