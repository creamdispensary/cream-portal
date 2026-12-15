"use client";
import { useEffect } from "react";
/** Remembers the chosen view (list or icons) for next time. */
export default function FilesViewSave({ view }: { view: "list" | "grid" }) {
  useEffect(() => { document.cookie = `fl-view=${view}; path=/; max-age=31536000; samesite=lax`; }, [view]);
  return null;
}
