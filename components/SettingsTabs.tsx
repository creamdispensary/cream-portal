"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon, { type IconName } from "./Icon";

const tabs: readonly (readonly [string, string, IconName, boolean])[] = [
  ["/settings/users", "Users", "users", false],
  ["/settings/clock-location", "Clock-in Location", "shield", true],
  ["/settings/health", "System Health", "pulse", true],
];

export default function SettingsTabs({ admin }: { admin: boolean }) {
  const p = usePathname();
  return (
    <nav className="tabs">
      {tabs.filter(([, , , adminOnly]) => admin || !adminOnly).map(([h, l, ic]) => (
        <Link key={h} href={h} className={p === h ? "on" : ""}><Icon name={ic} size={17} />{l}</Link>
      ))}
    </nav>
  );
}
