"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { SessionBadge } from "@/components/SessionIcon";
import { dayKey, type SessionLite } from "@/lib/sessionMeta";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// Monday-based weekday index (0 = Mon … 6 = Sun).
function monIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

function prettyDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function shortDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SessionCalendar({ sessions }: { sessions: SessionLite[] }) {
  const router = useRouter();
  // Group sessions by local day.
  const byDay = useMemo(() => {
    const m = new Map<string, SessionLite[]>();
    for (const s of sessions) {
      const k = dayKey(s.startedAt);
      const list = m.get(k);
      if (list) list.push(s);
      else m.set(k, [s]);
    }
    return m;
  }, [sessions]);

  const todayKey = dayKey(new Date().toISOString());
  // Start on the most recent session's month, falling back to this month.
  const latest = sessions[0]?.startedAt;
  const initial = latest ? new Date(latest) : new Date();

  const [year, setYear] = useState(initial.getFullYear());
  const [month, setMonth] = useState(initial.getMonth()); // 0-11
  const [modalDay, setModalDay] = useState<string | null>(null);
  // Touch "peek": holding a badge shows its card; releasing hides it without navigating.
  const [peek, setPeek] = useState<string | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peeked = useRef(false);
  function endHold() {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setPeek(null);
  }

  // Close the modal on Escape.
  useEffect(() => {
    if (!modalDay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalDay(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalDay]);

  const firstOfMonth = new Date(year, month, 1);
  const leading = monIndex(firstOfMonth);
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: ({ day: number; key: string } | null)[] = [];
  for (let i = 0; i < leading; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ day, key });
  }

  function step(delta: number) {
    const m = month + delta;
    const y = year + Math.floor(m / 12);
    const mm = ((m % 12) + 12) % 12;
    setYear(y);
    setMonth(mm);
  }

  const modalSessions = modalDay ? (byDay.get(modalDay) ?? []) : [];

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold text-lg">
          {MONTHS[month]} {year}
        </h2>
        <div className="flex items-center gap-1">
          <button
            onClick={() => step(-1)}
            aria-label="Previous month"
            className="w-8 h-8 grid place-items-center rounded-lg text-foreground/70 hover:bg-black/4"
          >
            ‹
          </button>
          <button
            onClick={() => {
              const now = new Date();
              setYear(now.getFullYear());
              setMonth(now.getMonth());
            }}
            className="text-xs px-2 h-8 rounded-lg text-foreground/70 hover:bg-black/4"
          >
            Today
          </button>
          <button
            onClick={() => step(1)}
            aria-label="Next month"
            className="w-8 h-8 grid place-items-center rounded-lg text-foreground/70 hover:bg-black/4"
          >
            ›
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted mb-1">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell, i) => {
          if (!cell) return <div key={`b${i}`} />;
          const items = byDay.get(cell.key) ?? [];
          const isToday = cell.key === todayKey;
          const has = items.length > 0;
          return (
            <button
              key={cell.key}
              onClick={() => {
                // A long-press just peeked at a card; don't also navigate.
                if (peeked.current) {
                  peeked.current = false;
                  return;
                }
                if (!has) return;
                // Single session: skip the modal, go straight to it.
                if (items.length === 1) router.push(items[0].href);
                else setModalDay(cell.key);
              }}
              disabled={!has}
              className={`h-12 rounded-lg border p-0.5 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                isToday ? "border-accent" : "border-transparent"
              } ${has ? "cursor-pointer hover:bg-black/4" : "cursor-default"}`}
            >
              <span
                className={`text-[11px] leading-none ${
                  isToday ? "font-bold text-accent" : "text-foreground/70"
                }`}
              >
                {cell.day}
              </span>
              {has && (
                <span className="flex justify-center gap-0.5">
                  {items.slice(0, 2).map((s) => (
                    <span
                      key={s.kind + s.id}
                      className="relative group/badge select-none [-webkit-touch-callout:none]"
                      onTouchStart={() => {
                        peeked.current = false;
                        holdTimer.current = setTimeout(() => {
                          peeked.current = true;
                          setPeek(s.kind + s.id);
                        }, 550);
                      }}
                      onTouchEnd={endHold}
                      onTouchMove={endHold}
                      onTouchCancel={endHold}
                      onContextMenu={(e) => e.preventDefault()}
                    >
                      <SessionBadge s={s} size="md" tooltip={false} />
                      {/* Hover summary card; edge columns anchor inward so it stays on screen. */}
                      <span
                        className={`pointer-events-none absolute bottom-full mb-2 z-40 w-max max-w-64 block transition-[opacity,visibility] duration-150 group-hover/badge:visible group-hover/badge:opacity-100 group-hover/badge:delay-200 ${
                          peek === s.kind + s.id ? "visible opacity-100" : "invisible opacity-0"
                        } rounded-xl border border-border bg-card shadow-lg px-3 py-2.5 text-left ${
                          i % 7 < 2
                            ? "left-0"
                            : i % 7 > 4
                              ? "right-0"
                              : "left-1/2 -translate-x-1/2"
                        }`}
                      >
                        <span className="block font-semibold text-sm leading-snug truncate">
                          {s.name}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-muted mt-0.5 whitespace-nowrap">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} />
                          {s.typeLabel} · {shortDay(cell.key)} · {timeOf(s.startedAt)}
                        </span>
                        {/* Stats wrap between items, never mid-item. */}
                        <span className="flex flex-wrap gap-x-3 gap-y-0.5 mt-2 text-sm tabular-nums">
                          {s.meta.split(" · ").map((part) => (
                            <span key={part} className="whitespace-nowrap">
                              {part}
                            </span>
                          ))}
                        </span>
                      </span>
                    </span>
                  ))}
                  {items.length > 2 && (
                    <span className="text-[11px] text-muted self-center">
                      +{items.length - 2}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Day modal */}
      {modalDay && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setModalDay(null)}
        >
          <div className="absolute inset-0 bg-black/40" />
          <div
            className="relative w-full max-w-md bg-card border border-border rounded-2xl shadow-xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 className="font-semibold text-lg leading-tight">
                  {prettyDay(modalDay)}
                </h3>
                <p className="text-xs text-muted">
                  {modalSessions.length} session
                  {modalSessions.length === 1 ? "" : "s"}
                </p>
              </div>
              <button
                onClick={() => setModalDay(null)}
                aria-label="Close"
                className="w-8 h-8 grid place-items-center rounded-lg text-foreground/70 hover:bg-black/4 -mr-1 -mt-1"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              {modalSessions.map((s) => (
                <Link
                  key={s.kind + s.id}
                  href={s.href}
                  className="flex items-center gap-3 rounded-xl border border-border p-3 hover:bg-black/4"
                >
                  <SessionBadge s={s} size="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{s.name}</div>
                    <div className="text-xs text-muted">
                      {s.typeLabel} · {timeOf(s.startedAt)} · {s.meta}
                    </div>
                  </div>
                  <span className="text-muted shrink-0" aria-hidden>
                    ›
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
