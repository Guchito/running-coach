import type { SessionLite } from "@/lib/sessionMeta";

// Filled glyphs (Material): a runner for runs, a walker/bike/swimmer/rower for
// the other sports, a barbell for gym sessions, and a medal for races.
const SPORT_PATH: Record<string, string> = {
  running:
    "M13.49 5.48c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-3.6 13.9l1-4.4 2.1 2v6h2v-7.5l-2.1-2 .6-3c1.3 1.5 3.3 2.5 5.5 2.5v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1l-5.2 2.2v4.7h2v-3.4l1.8-.7-1.6 8.1-4.9-1-.4 2 7 1.4z",
  walking:
    "M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9L7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7",
  cycling:
    "M15.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM5 12c-2.8 0-5 2.2-5 5s2.2 5 5 5 5-2.2 5-5-2.2-5-5-5zm0 8.5c-1.9 0-3.5-1.6-3.5-3.5s1.6-3.5 3.5-3.5 3.5 1.6 3.5 3.5-1.6 3.5-3.5 3.5zm5.8-10l2.4-2.4.8.8c1.3 1.3 3 2.1 5.1 2.1V9c-1.5 0-2.7-.6-3.6-1.5l-1.9-1.9c-.5-.4-1-.6-1.6-.6s-1.1.2-1.4.6L7.8 8.4c-.4.4-.6.9-.6 1.4 0 .6.2 1.1.6 1.4L11 14v5h2v-6.2l-2.2-2.3zM19 12c-2.8 0-5 2.2-5 5s2.2 5 5 5 5-2.2 5-5-2.2-5-5-5zm0 8.5c-1.9 0-3.5-1.6-3.5-3.5s1.6-3.5 3.5-3.5 3.5 1.6 3.5 3.5-1.6 3.5-3.5 3.5z",
  swimming:
    "M22 21c-1.11 0-1.73-.37-2.18-.64-.37-.22-.6-.36-1.15-.36-.56 0-.78.13-1.15.36-.46.27-1.07.64-2.18.64s-1.73-.37-2.18-.64c-.37-.22-.6-.36-1.15-.36-.56 0-.78.13-1.15.36-.46.27-1.08.64-2.19.64-1.11 0-1.73-.37-2.18-.64-.37-.23-.6-.36-1.15-.36s-.78.13-1.15.36c-.46.27-1.08.64-2.19.64v-2c.56 0 .78-.13 1.15-.36.46-.27 1.08-.64 2.19-.64s1.73.37 2.18.64c.37.23.59.36 1.15.36.56 0 .78-.13 1.15-.36.46-.27 1.08-.64 2.19-.64 1.11 0 1.73.37 2.18.64.37.22.6.36 1.15.36s.78-.13 1.15-.36c.45-.27 1.07-.64 2.18-.64s1.73.37 2.18.64c.37.23.59.36 1.15.36v2zm0-4.5c-1.11 0-1.73-.37-2.18-.64-.37-.22-.6-.36-1.15-.36-.56 0-.78.13-1.15.36-.45.27-1.07.64-2.18.64s-1.73-.37-2.18-.64c-.37-.22-.6-.36-1.15-.36-.56 0-.78.13-1.15.36-.45.27-1.07.64-2.18.64s-1.73-.37-2.18-.64c-.37-.22-.6-.36-1.15-.36s-.78.13-1.15.36c-.47.27-1.09.64-2.2.64v-2c.56 0 .78-.13 1.15-.36.45-.27 1.07-.64 2.18-.64s1.73.37 2.18.64c.37.22.6.36 1.15.36.56 0 .78-.13 1.15-.36.45-.27 1.07-.64 2.18-.64s1.73.37 2.18.64c.37.22.6.36 1.15.36s.78-.13 1.15-.36c.45-.27 1.07-.64 2.18-.64s1.73.37 2.18.64c.37.22.6.36 1.15.36v2zM8.67 12c.56 0 .78-.13 1.15-.36.46-.27 1.08-.64 2.19-.64 1.11 0 1.73.37 2.18.64.37.22.6.36 1.15.36s.78-.13 1.15-.36c.12-.07.26-.15.41-.23L10.48 5C8.93 3.45 7.5 2.99 5 3v2.5c1.82-.01 2.89.39 4 1.5l1 1-3.25 3.25c.31.12.56.27.77.39.37.23.59.36 1.15.36z",
  rowing:
    "M8.5 14.5L4 19l1.5 1.5L9 17h2l-2.5-2.5zM15 1c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 20.01L18 24l-2.99-3.01V19.5l-7.1-7.09c-.31.05-.61.07-.91.07v-2.16c1.66.03 3.61-.87 4.67-2.04l1.4-1.55c.19-.21.43-.38.69-.5.29-.14.62-.23.96-.23h.03C15.99 6.01 17 7.02 17 8.26v5.75c0 .84-.35 1.61-.92 2.16l-3.58-3.58v-2.27c-.63.52-1.43 1.02-2.29 1.39L16.5 18H18l3 3.01z",
  sports:
    "M12 2a10 10 0 100 20 10 10 0 000-20zm0 2c1.3 0 2.5.4 3.5 1.1L12 8.2 8.5 5.1C9.5 4.4 10.7 4 12 4zM6.9 6.4l3.6 3.1-1.4 4.3-4.3 1.4A8 8 0 014 12c0-2.2 1.1-4.2 2.9-5.6zm10.2 0A8 8 0 0120 12c0 1.1-.2 2.2-.7 3.2L15 13.8l-1.4-4.3 3.5-3.1zM6.3 17.1l4.3-1.4L14 18.8a8 8 0 01-7.7-1.7zm9.7 1.7-3.4-3.1 1.4-4.3 4.3 1.4a8 8 0 01-2.3 6z",
};
const GYM_PATH =
  "M20.57 14.86L22 13.43 20.57 12 17 15.57 8.43 7 12 3.43 10.57 2 9.14 3.43 7.71 2 5.57 4.14 4.14 2.71 2.71 4.14l1.43 1.43L2 7.71l1.43 1.43L2 10.57 3.43 12 7 8.43 15.57 17 12 20.57 13.43 22l1.43-1.43L16.29 22l2.14-2.14 1.43 1.43 1.43-1.43-1.43-1.43L22 16.29z";

export function SessionGlyph({
  kind,
  type,
  isRace,
  className,
}: {
  kind: "run" | "gym";
  type?: string;
  isRace?: boolean;
  className?: string;
}) {
  if (kind === "run" && isRace) {
    // Ribbon pair over a medallion, the star knocked out of the disc so the
    // glyph still reads at 12px.
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
        <path d="M9.6 2H6.1l3.3 5.9c.8-.5 1.6-.8 2.6-.9L9.6 2z" />
        <path d="M14.4 2h3.5l-3.3 5.9c-.8-.5-1.6-.8-2.6-.9L14.4 2z" />
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 8.6a6.7 6.7 0 100 13.4 6.7 6.7 0 000-13.4zm0 2.8l1.2 2.4 2.7.4-1.95 1.9.46 2.66L12 17.5l-2.41 1.26.46-2.66L8.1 14.2l2.7-.4L12 11.4z"
        />
      </svg>
    );
  }
  if (kind === "run" && type === "treadmill") {
    // The runner, shrunk and lifted onto a belt with a console post.
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
        <path d={SPORT_PATH.running} transform="translate(3 1.8) scale(0.78)" />
        <rect x="1" y="20" width="22" height="2.4" rx="1.2" />
        <rect x="19.6" y="9" width="2" height="11" rx="1" />
      </svg>
    );
  }
  const d = kind === "run" ? SPORT_PATH[type ?? "running"] ?? SPORT_PATH.running : GYM_PATH;
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d={d} />
    </svg>
  );
}

// An outlined circle (a thin line) in the session's colour, with the icon inside
// drawn in that same colour.
export function SessionBadge({
  s,
  size = "sm",
  tooltip = true,
}: {
  s: Pick<SessionLite, "kind" | "color" | "typeLabel" | "name"> & { type?: string; isRace?: boolean };
  size?: "sm" | "md" | "lg";
  tooltip?: boolean; // native title tooltip; off where a custom card already shows the name
}) {
  const box = size === "lg" ? "w-9 h-9" : size === "md" ? "w-7 h-7" : "w-5 h-5";
  const icon = size === "lg" ? "w-5 h-5" : size === "md" ? "w-4 h-4" : "w-3 h-3";
  return (
    <span
      className={`${box} rounded-full grid place-items-center border-2 bg-card shrink-0`}
      style={{ borderColor: s.color, color: s.color }}
      title={tooltip ? `${s.typeLabel} · ${s.name}` : undefined}
    >
      <SessionGlyph kind={s.kind} type={s.type} isRace={s.isRace} className={icon} />
    </span>
  );
}
