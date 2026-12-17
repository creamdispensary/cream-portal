"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon from "./Icon";

const tabs = [
  ["/settings/clock-location", "Clock-in Location", "shield"],
  ["/settings/health", "System Health", "pulse"],
] as const;

export default function SettingsTabs() {
  const p = usePathname();
  return (
    <nav className="tabs">
      {tabs.map(([h, l, ic]) => (
        <Link key={h} href={h} className={p === h ? "on" : ""}><Icon name={ic} size={17} />{l}</Link>
      ))}
    </nav>
  );
}
