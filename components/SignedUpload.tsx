"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

/** "Upload signed copy": pick a scan or phone photo; saved next to the warning in Drive. */
export default function SignedUpload({ id }: { id: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [msg, setMsg] = useState("");
  const router = useRouter();
  async function send(file: File) {
    setState("busy"); setMsg("");
    const fd = new FormData(); fd.append("file", file);
    try {
      const r = await fetch(`/api/notes/${id}/signed`, { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setState("error"); setMsg(j.error ?? "Upload failed."); return; }
      setState("idle"); router.refresh();
    } catch { setState("error"); setMsg("Upload failed. Check the connection and try again."); }
  }
  return (
    <span>
      <input ref={input} type="file" accept="application/pdf,image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ""; }} />
      <button type="button" className="ghost" disabled={state === "busy"} onClick={() => input.current?.click()}>{state === "busy" ? "Uploading…" : "Upload signed copy"}</button>
      {state === "error" && <div role="alert" style={{ color: "#c92a27", fontSize: ".85rem" }}>{msg}</div>}
    </span>
  );
}
