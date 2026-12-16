"use client";

import { useState } from "react";
import type { PlanDay } from "@/lib/types";
import { formatKg } from "@/lib/gymProgress";
import { toGpx } from "@/lib/routeSuggest";
import type { LatLng } from "@/lib/sessionMeta";
import { RouteMap } from "./RouteMap";

// The weekly plan's day grid. Days that carry a strength prescription expand
// on tap to show exactly what to lift; every other day stays a static card.

const DAY_TYPE_COLOR: Record<string, string> = {
  easy: "#10b981",
  recovery: "#94a3b8",
  long: "#2563eb",
  tempo: "#f59e0b",
  intervals: "#e11d48",
  race: "#7c3aed",
  cross: "#0ea5e9",
  // Clearly apart from easy's emerald; the fuchsia only ever appears as a
  // tinted label, so it reads as a category, not decoration.
  strength: "#c026d3",
  rest: "#94a3b8",
};

const DAYS_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function DayHeader({ d, done, showDay = true }: { d: PlanDay; done: boolean; showDay?: boolean }) {
  return (
    // min-w-0 all the way down: iOS Safari sizes grid tracks to a nowrap
    // (truncate) title's full width unless every level can shrink — Chrome
    // forgives this, WebKit doesn't, and the whole page overflows sideways.
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        {showDay && <span className="text-xs font-semibold w-8 shrink-0 text-muted">{d.day}</span>}
        <span className="font-medium truncate min-w-0">{d.title}</span>
        {done && (
          <span className="text-good text-sm shrink-0" title="Completed">
            ✓
          </span>
        )}
      </div>
      <div className="text-sm text-muted mt-1.5 flex items-center gap-1.5">
        {/* Day-type as a tinted pill: same treatment the splits table uses
            for interval intensity. */}
        <span
          className="inline-flex items-center text-xs font-medium capitalize px-2 py-0.5 rounded-full"
          style={{
            color: `color-mix(in srgb, ${DAY_TYPE_COLOR[d.type] ?? "#94a3b8"} 65%, black)`,
            backgroundColor: `${DAY_TYPE_COLOR[d.type] ?? "#94a3b8"}1a`,
          }}
        >
          {d.type}
        </span>
        {d.distanceKm ? <span>{d.distanceKm} km</span> : null}
      </div>
      {d.detail && <div className="text-sm text-muted mt-1">{d.detail}</div>}
    </div>
  );
}

type Suggestion = {
  source: "past" | "generated";
  runId?: number;
  name?: string;
  distanceM: number;
  track: LatLng[];
};

const NO_ROUTE = new Set(["rest", "cross", "strength"]);
const linkBtn = "tap text-xs font-medium text-accent hover:underline cursor-pointer disabled:opacity-50";

// "Route" on a running day: a past run of about that distance, or a new loop
// from the usual start (see app/api/route-suggest). "Another" asks for a
// different loop; the GPX file is for watch apps that import routes.
function DayRoute({ km }: { km: number }) {
  const [route, setRoute] = useState<Suggestion | null>(null);
  const [seed, setSeed] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(nextSeed: number) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/route-suggest?km=${km}&seed=${nextSeed}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Could not suggest a route.");
      setRoute(body);
      setSeed(nextSeed);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not suggest a route.");
    } finally {
      setLoading(false);
    }
  }

  function downloadGpx(r: Suggestion) {
    const url = URL.createObjectURL(
      new Blob([toGpx(r.track, `${km} km route`)], { type: "application/gpx+xml" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `route-${km}km.gpx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mt-2">
      {!route && (
        <button type="button" className={linkBtn} disabled={loading} onClick={() => load(0)}>
          {loading ? "Finding a route…" : "Route"}
        </button>
      )}
      {route && (
        <div className="space-y-2">
          <RouteMap tracks={[route.track]} />
          <div className="flex items-center justify-between gap-3 flex-wrap text-xs text-muted">
            <span className="min-w-0 truncate">
              {route.source === "past" ? (
                <a href={`/runs/${route.runId}`} className="text-accent hover:underline">
                  {route.name}
                </a>
              ) : (
                "New loop"
              )}{" "}
              · {(route.distanceM / 1000).toFixed(1)} km
            </span>
            <span className="flex items-center gap-3 shrink-0">
              <button type="button" className={linkBtn} disabled={loading} onClick={() => load(seed + 1)}>
                {loading ? "Finding…" : "Another"}
              </button>
              <button type="button" className={linkBtn} onClick={() => downloadGpx(route)}>
                Download GPX
              </button>
            </span>
          </div>
        </div>
      )}
      {error && <div className="text-xs text-red-600 mt-1">{error}</div>}
    </div>
  );
}

// The coach often writes run + gym as ONE entry ("Easy 4km + Pull", type
// easy, with exercises). Show it as two sessions: the run, then the lifting.
function splitCombined(d: PlanDay): PlanDay[] {
  if (!d.exercises?.length || d.type === "strength") return [d];
  const [runTitle, gymTitle] = d.title.split(/\s+\+\s+/, 2);
  return [
    { ...d, title: gymTitle ? runTitle : d.title, exercises: null },
    {
      ...d,
      type: "strength",
      title: (gymTitle ?? "Strength").replace(/\s*\(strength\)\s*$/i, ""),
      detail: "",
      distanceKm: null,
    },
  ];
}

export function WeeklyPlanDays({
  days,
  doneDays,
}: {
  days: PlanDay[];
  doneDays: string[]; // "Mon:easy"-style day:type keys marked completed by adherence
}) {
  // Keyed "Mon-0", "Mon-1": a day can hold two sessions (e.g. run + gym).
  const [openKey, setOpenKey] = useState<string | null>(null);
  const done = new Set(doneDays);
  // Stable sort keeps the coach's within-day order (usually AM before PM).
  const sorted = days.flatMap(splitCombined).sort(
    (a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day)
  );
  const groups: PlanDay[][] = [];
  for (const d of sorted) {
    const last = groups[groups.length - 1];
    if (last && last[0].day === d.day) last.push(d);
    else groups.push([d]);
  }

  function renderSession(d: PlanDay, key: string, multi: boolean) {
    const exercises = d.exercises ?? [];
    const header = <DayHeader d={d} done={done.has(`${d.day}:${d.type}`)} showDay={!multi} />;
    if (exercises.length === 0) {
      return (
        <>
          {header}
          {d.distanceKm && d.distanceKm > 0 && !NO_ROUTE.has(d.type) ? (
            <DayRoute km={d.distanceKm} />
          ) : null}
        </>
      );
    }

    const open = openKey === key;
    return (
      <>
        <button
          type="button"
          onClick={() => setOpenKey(open ? null : key)}
          aria-expanded={open}
          className="group w-full text-left cursor-pointer"
        >
          <div className="relative pr-6">
            {header}
            {/* Chevron: the only hint needed that this day opens. */}
            <svg
              className={`absolute right-0 top-1 w-4 h-4 text-muted transition-transform duration-200 ease-out group-hover:text-foreground ${
                open ? "rotate-180" : ""
              }`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
            {!open && (
              <div className="text-xs text-muted mt-1.5">
                {exercises.length} exercises — tap to see the session
              </div>
            )}
          </div>
        </button>

        {/* Grid-rows expand: height animates without measuring content. */}
        <div
          className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          }`}
        >
          <div className="overflow-hidden">
            <ul className="mt-3 pt-1 border-t border-border divide-y divide-border/70">
              {exercises.map((e, i) => (
                <li key={i} className="py-2 first:pt-2 last:pb-0.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm min-w-0">{e.name}</span>
                    <span className="font-mono text-sm tabular-nums shrink-0">
                      {e.sets} × {e.reps}
                      {e.weightKg != null && (
                        <span className="text-muted"> · {formatKg(e.weightKg)} kg</span>
                      )}
                    </span>
                  </div>
                  {e.note && <div className="text-xs text-muted mt-0.5">{e.note}</div>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </>
    );
  }

  return (
    // grid-cols-1 (not a bare `grid`): Tailwind's col classes use
    // minmax(0,1fr) tracks, which stops WebKit from sizing the mobile column
    // to the widest nowrap content and pushing the page sideways.
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {groups.map((g) => {
        const day = g[0].day;
        const multi = g.length > 1;
        const open = openKey?.startsWith(`${day}-`) ?? false;
        return (
          <div
            key={day}
            className={`min-w-0 rounded-xl border p-3 transition-[border-color] duration-150 ${
              open ? "border-accent/40" : "border-border"
            }`}
          >
            {multi && (
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs font-semibold text-muted">{day}</span>
                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-accent/10 text-accent">
                  {g.length} sessions
                </span>
              </div>
            )}
            {g.map((d, i) => {
              const key = `${day}-${i}`;
              if (!multi) return <div key={key}>{renderSession(d, key, false)}</div>;
              return (
                // Numbered rail: each session reads as part of the same day,
                // not a separate one.
                <div
                  key={key}
                  className={`flex gap-2.5 ${i > 0 ? "mt-3 pt-3 border-t border-dashed border-border" : ""}`}
                >
                  <span className="mt-0.5 w-5 h-5 shrink-0 rounded-full bg-border/60 text-muted text-[11px] font-semibold flex items-center justify-center tabular-nums">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">{renderSession(d, key, true)}</div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
