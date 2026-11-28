"use client";
import { useEffect, useState } from "react";
import { clockIn, clockOut } from "@/app/actions";

function fmt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export default function ClockPanel({ sinceISO, sinceLabel }: { sinceISO: string | null; sinceLabel: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const since = sinceISO ? new Date(sinceISO).getTime() : null;
  return (
    <div className="clock">
      {since ? (
        <>
          <div>
            <div className="muted">Clocked in since {sinceLabel}</div>
            <div className="big" aria-live="off">{fmt(now - since)}</div>
          </div>
          <form action={clockOut}><button className="danger">Clock out</button></form>
        </>
      ) : (
        <>
          <div>
            <div className="muted">You are not clocked in</div>
            <div className="big">{new Date(now).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}</div>
          </div>
          <form action={clockIn}><button>Clock in</button></form>
        </>
      )}
    </div>
  );
}
