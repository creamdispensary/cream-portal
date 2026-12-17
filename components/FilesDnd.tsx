"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Drag a file or folder onto a folder in the list or onto any folder in the breadcrumb (My Drive > ... ) to move it, like Google Drive. */
export default function FilesDnd() {
  const router = useRouter();
  useEffect(() => {
    const root = document.getElementById("fl-root");
    if (!root) return;
    const rows = () => [...root.querySelectorAll<HTMLElement>(".fl-row[data-id]")];
    const start = (e: DragEvent) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>(".fl-row[data-id]");
      if (!row || row.dataset.locked === "1") { e.preventDefault(); return; }
      e.dataTransfer!.setData("application/x-cream-item", row.dataset.id!);
      e.dataTransfer!.effectAllowed = "move";
    };
    const target = (e: DragEvent) => (e.target as HTMLElement).closest<HTMLElement>('.fl-row[data-folder="1"], .fl-crumb a[data-folder="1"]');
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("application/x-cream-item")) return;
      const t = target(e);
      root.querySelectorAll(".fl-dropt").forEach((x) => x.classList.remove("fl-dropt"));
      if (t) { e.preventDefault(); t.classList.add("fl-dropt"); }
    };
    const drop = async (e: DragEvent) => {
      const id = e.dataTransfer?.getData("application/x-cream-item");
      const t = target(e);
      root.querySelectorAll(".fl-dropt").forEach((x) => x.classList.remove("fl-dropt"));
      if (!id || !t || t.dataset.id === id) return;
      e.preventDefault();
      const r = await fetch(`/api/files/${id}/move`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: t.dataset.id }) }).catch(() => null);
      if (r && !r.ok) window.alert((await r.text()).slice(0, 200));
      router.refresh();
    };
    root.addEventListener("dragstart", start); root.addEventListener("dragover", over); root.addEventListener("drop", drop);
    return () => { root.removeEventListener("dragstart", start); root.removeEventListener("dragover", over); root.removeEventListener("drop", drop); };
  }, [router]);
  return null;
}
