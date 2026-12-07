"use client";
import { useState } from "react";

/** Pick a picture from the device; it is cropped to a square and shrunk to 256 px here in the browser, then uploaded. */
export default function AvatarUpload() {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setMsg(""); setBusy(true);
    try {
      if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type)) throw new Error("Use a JPG, PNG or WebP picture.");
      const img = await new Promise<HTMLImageElement>((ok, bad) => {
        const url = URL.createObjectURL(f);
        const i = new Image();
        i.onload = () => { URL.revokeObjectURL(url); ok(i); };
        i.onerror = () => { URL.revokeObjectURL(url); bad(new Error("That picture couldn't be opened.")); };
        i.src = url;
      });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 256, 256);
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
      if (!blob) throw new Error("That picture couldn't be prepared.");
      const fd = new FormData();
      fd.append("file", blob, "avatar.jpg");
      const r = await fetch("/api/avatar", { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the picture.");
      window.location.href = "/account/profile?ok=Your+picture+was+saved.#avatar";
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't save the picture.");
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="btn ghost" style={{ display: "inline-block", cursor: busy ? "wait" : "pointer" }}>
        {busy ? "Uploading…" : "Upload my own picture"}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={onFile} disabled={busy} style={{ display: "none" }} />
      </label>
      <div className="muted" style={{ fontSize: ".85rem" }}>JPG, PNG or WebP. It is cropped to a square from the middle and shown as a circle.</div>
      {msg && <div className="msg error">{msg}</div>}
    </div>
  );
}
