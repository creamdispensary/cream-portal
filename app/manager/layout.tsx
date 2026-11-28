import ManagerTabs from "@/components/ManagerTabs";
import { isAdmin, requireManager } from "@/lib/auth";

export default async function ManagerLayout({ children }: { children: React.ReactNode }) {
  const u = await requireManager();
  return (
    <>
      <h1>Manager {isAdmin(u) ? "(Admin)" : "(View + time cards)"}</h1>
      <ManagerTabs admin={isAdmin(u)} />
      {children}
    </>
  );
}
