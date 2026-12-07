"use client";
import { useEffect, useState } from "react";
import { clockIn, clockOut } from "@/app/actions";
import Icon from "./Icon";

function fmt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export default function ClockPanel({ sinceISO, sinceLabel, blocked = "" }: { sinceISO: string | null; sinceLabel: string | null; blocked?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const since = sinceISO ? new Date(sinceISO).getTime() : null;
  return (
    <div className={`clock${since ? " on" : ""}`}>
      {since ? (
        <>
          <div>
            <div className="muted"><span className="dot" />You're clocked in since {sinceLabel}</div>
            <div className="big" aria-live="off">{fmt(now - since)}</div>
          </div>
          {blocked ? (
            <div className="clock-blocked"><button className="danger clock-btn" disabled aria-disabled><Icon name="stop" size={26} />Clock out</button><div className="muted" style={{ maxWidth: 260, marginTop: ".4rem" }}>{blocked}</div></div>
          ) : (
            <form action={clockOut}><button className="danger clock-btn"><Icon name="stop" size={26} />Clock out</button></form>
          )}
        </>
      ) : (
        <>
          <div>
            <div className="muted">Not clocked in yet. Ready when you are!</div>
            <div className="big">{new Date(now).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}</div>
          </div>
          {blocked ? (
            <div className="clock-blocked"><button className="clock-btn in" disabled aria-disabled><Icon name="play" size={26} />Clock in</button><div className="muted" style={{ maxWidth: 260, marginTop: ".4rem" }}>{blocked}</div></div>
          ) : (
            <form action={clockIn}><button className="clock-btn in"><Icon name="play" size={26} />Clock in</button></form>
          )}
        </>
      )}
    </div>
  );
}
