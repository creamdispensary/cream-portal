"use client";
import { useEffect, useRef } from "react";
import { logout } from "@/app/actions";

// Shared store computers: sign out after 5 idle minutes so nobody clocks in under someone else's name.
export default function IdleLogout({ minutes = 5 }: { minutes?: number }) {
  const t = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    const reset = () => {
      clearTimeout(t.current);
      t.current = setTimeout(() => void logout(), minutes * 60_000);
    };
    const evs = ["mousemove", "keydown", "click", "touchstart", "scroll"];
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(t.current);
      evs.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [minutes]);
  return null;
}
