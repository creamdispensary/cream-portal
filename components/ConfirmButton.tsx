"use client";

/** A submit button that asks "are you sure?" first. Use inside a <form action={serverAction}>. */
export default function ConfirmButton({ message, children, className = "danger" }: { message: string; children: React.ReactNode; className?: string }) {
  return (
    <button className={className} onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}>
      {children}
    </button>
  );
}
