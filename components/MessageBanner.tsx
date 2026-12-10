"use client";
import { useState, useTransition } from "react";
import { ackMessage } from "@/app/actions";
import Icon from "./Icon";

export type Banner = { id: string; body: string; author: string; when: string };

/** Announcement card at the very top of the dashboard. Only exists while there is a live message for this person. */
export default function MessageBanner({ messages }: { messages: Banner[] }) {
  const [gone, setGone] = useState<string[]>([]);
  const [, start] = useTransition();
  const left = messages.filter((m) => !gone.includes(m.id));
  if (left.length === 0) return null;
  const m = left[0];
  const gotIt = () => { setGone((g) => [...g, m.id]); start(() => { void ackMessage(m.id); }); };
  return (
    <section className="msg-banner" aria-label="Message from management">
      <span className="msg-icon"><Icon name="megaphone" size={30} /></span>
      <div className="msg-main">
        <div className="msg-kicker">Message from management</div>
        <p className="msg-body">{m.body}</p>
        <div className="msg-meta">Posted by {m.author} · {m.when}</div>
      </div>
      <div className="msg-actions">
        <button type="button" className="msg-got" onClick={gotIt}><Icon name="check" size={18} />Got it</button>
        {left.length > 1 && <span className="msg-more">{left.length - 1} more message{left.length - 1 === 1 ? "" : "s"} after this one</span>}
      </div>
    </section>
  );
}
