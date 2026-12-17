import SettingsTabs from "@/components/SettingsTabs";
import { isAdmin, requireManager } from "@/lib/auth";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const u = await requireManager();
  return (
    <>
      <h1>Settings</h1>
      <SettingsTabs admin={isAdmin(u)} />
      {children}
    </>
  );
}
