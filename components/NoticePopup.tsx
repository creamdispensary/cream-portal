"use client";
import { useState } from "react";
import { dismissNotices } from "@/app/actions";

export type Notice = { id: string; title: string; body: string; when: string };

/** Popup shown on load for unseen messages; the X marks them as seen. */
export default function NoticePopup({ notices }: { notices: Notice[] }) {
  const [open, setOpen] = useState(true);
  if (!open || notices.length === 0) return null;
  const close = () => { setOpen(false); void dismissNotices(notices.map((n) => n.id)); };
  return (
    <div className="notice-back" role="dialog" aria-modal="true" aria-label="Notifications">
      <div className="notice-box">
        <button type="button" className="notice-x" onClick={close} aria-label="Close">✕</button>
        {notices.map((n) => (
          <div key={n.id} className="notice-item">
            <h3>{n.title}</h3>
            <p>{n.body}</p>
            <p className="muted">{n.when}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
