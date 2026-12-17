import type { Metadata } from "next";
import Link from "next/link";
import { Montserrat, Poppins } from "next/font/google";
import "./globals.css";

const montserrat = Montserrat({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-montserrat", display: "swap" });
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-poppins", display: "swap" });
import IdleLogout from "@/components/IdleLogout";
import { logout } from "./actions";
import { getCurrentUser, isAdmin, isManager } from "@/lib/auth";
import Icon from "@/components/Icon";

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
            <Link href="/"><Icon name="home" size={18} />Home</Link>
            {user && isManager(user) && <Link href="/manager"><Icon name="grid" size={18} />Scheduling & Payroll</Link>}
            {user && isManager(user) && <Link href="/tasks"><Icon name="list" size={18} />Tasks</Link>}
            {user && isManager(user) && <Link href="/messages"><Icon name="megaphone" size={18} />Messages</Link>}
            {user && isManager(user) && <Link href="/files"><Icon name="folder" size={18} />Files</Link>}
            {user && isAdmin(user) && <Link href="/settings"><Icon name="gear" size={18} />Settings</Link>}
          </nav>
          <div className="who">
            {user ? (
              <>
                <Link href="/account/profile" className="who-link"><Icon name="user" size={16} />My profile</Link>
                <span className="who-name">{user.name} · {user.role === "ADMIN" ? "Admin" : user.role === "MANAGER" ? "Manager" : "Staff"}</span>
                <form action={logout}><button className="gold" style={{ padding: ".3rem .9rem", fontSize: ".9rem", minHeight: 38 }}><Icon name="logout" size={16} />Sign out</button></form>
              </>
            ) : (
              <Link href="/login" className="btn gold" style={{ padding: ".3rem .9rem", minHeight: 38 }}><Icon name="login" size={16} />Staff sign in</Link>
            )}
          </div>
        </header>
        {user && <IdleLogout />}
        <main>{children}</main>
      </body>
    </html>
  );
}
