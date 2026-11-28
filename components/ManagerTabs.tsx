"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const tabs = [
  ["/manager", "Overview"],
  ["/manager/hours", "Hours & Labor"],
  ["/manager/timecards", "Time Cards & Sick"],
  ["/manager/time-off", "Time Off"],
  ["/manager/schedule", "Scheduling"],
  ["/manager/employees", "Employees"],
  ["/manager/settings", "Payroll Settings"],
  ["/manager/health", "System Health"],
] as const;

export default function ManagerTabs({ admin }: { admin: boolean }) {
  const p = usePathname();
  return (
    <nav className="tabs">
      {tabs.filter(([h]) => admin || (h !== "/manager/settings" && h !== "/manager/hours" && h !== "/manager/health")).map(([h, l]) => (
        <Link key={h} href={h} className={p === h ? "on" : ""}>{l}</Link>
      ))}
    </nav>
  );
}
