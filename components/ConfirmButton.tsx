"use client";

/** A submit button that asks "are you sure?" first. Use inside a <form action={serverAction}>. */
export default function ConfirmButton({ message, children, className = "danger", name, value }: { message: string; children: React.ReactNode; className?: string; name?: string; value?: string }) {
  return (
    <button className={className} name={name} value={value} onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}>
      {children}
    </button>
  );
}
