"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon, { type IconName } from "./Icon";

const tabs: readonly (readonly [string, string, IconName])[] = [
  ["/manager", "Overview", "grid"],
  ["/manager/hours", "Hours & Labor", "chart"],
  ["/manager/timecards", "Time Cards & Sick", "clock"],
  ["/manager/time-off", "Time Off", "palm"],
  ["/manager/schedule", "Scheduling", "calendar"],
  ["/manager/swaps", "Shift Swaps", "list"],
  ["/manager/notes", "Notes To File", "pencil"],
  ["/manager/messages", "Messages", "megaphone"],
  ["/manager/employees", "Employees", "users"],
  ["/manager/settings", "Payroll Settings", "card"],
  ["/manager/clock-location", "Clock-in Location", "shield"],
  ["/manager/health", "System Health", "pulse"],
];

export default function ManagerTabs({ admin }: { admin: boolean }) {
  const p = usePathname();
  return (
    <nav className="tabs">
      {tabs.filter(([h]) => admin || (h !== "/manager/settings" && h !== "/manager/hours" && h !== "/manager/health" && h !== "/manager/clock-location")).map(([h, l, ic]) => (
        <Link key={h} href={h} className={p === h ? "on" : ""}><Icon name={ic} size={17} />{l}</Link>
      ))}
    </nav>
  );
}
