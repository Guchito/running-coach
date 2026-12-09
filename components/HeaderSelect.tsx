"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Compact dropdown for the Coach page header that saves on change (PUT
// `{ [field]: value }` to `endpoint`, revert on failure). The demo can't save
// (it would overwrite the owner's setting), so its pick only goes to onChange
// and rides along with each chat request instead.
export function HeaderSelect({
  label,
  initial,
  options,
  endpoint,
  field,
  ariaLabel,
  demo,
  onChange,
}: {
  label: string; // small title above the select
  initial: string;
  options: readonly { id: string; label: string }[];
  endpoint: string;
  field: string;
  ariaLabel: string;
  demo?: boolean;
  onChange?: (value: string) => void; // every change (incl. a failed save's revert)
}) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function change(next: string) {
    const prev = value;
    setValue(next);
    onChange?.(next);
    if (demo) return;
    setBusy(true);
    setError(false);
    const res = await fetch(endpoint, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: next }),
    }).catch(() => null);
    if (res?.ok) router.refresh();
    else {
      setValue(prev);
      onChange?.(prev);
      setError(true);
    }
    setBusy(false);
  }

  return (
    <label className="flex flex-col gap-0.5 text-xs text-muted">
      <span className="text-[10px] uppercase tracking-wide">{label}</span>
      <div className="relative">
        <select
          value={value}
          disabled={busy}
          onChange={(e) => change(e.target.value)}
          className="appearance-none bg-transparent border border-border rounded-lg pl-2 pr-6 py-1 text-xs font-medium text-foreground outline-none cursor-pointer hover:border-accent focus:border-accent disabled:opacity-50"
          aria-label={ariaLabel}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <svg
          className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </div>
      {error && <span className="text-red-600">Couldn&apos;t switch</span>}
    </label>
  );
}
