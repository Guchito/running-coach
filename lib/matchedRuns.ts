import type { RunRow } from "./types";
import { trackOf, type LatLng } from "./sessionMeta";

// Metres between two points; equirectangular is plenty at a few hundred metres.
function metres(a: LatLng, b: LatLng): number {
  const x = (b[1] - a[1]) * Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180));
  return Math.hypot(x, b[0] - a[0]) * 111_320;
}

// Runs "like this one": same indoor/outdoor, within ±5% distance and, when both
// have GPS, starting within 250 m of it. Finishes aren't compared: they land
// wherever the watch gets stopped. Without GPS on either side, distance alone.
// Avg and max HR each within ±4 bpm too, so a tempo or strides run isn't
// compared with a Z2 run (each skipped when either run lacks that value).
// Includes the run itself; oldest first.
// ponytail: no direction/shape check (Strava does one); add if loops run the
// opposite way or different routes from the same door get lumped together.
export function matchedRuns(run: RunRow, runs: RunRow[], tolM = 250, tolDist = 0.05, tolHr = 4): RunRow[] {
  const start = (r: RunRow) => trackOf(r.summary?.series ?? [])[0];
  const mine = start(run);
  return runs
    .filter((r) => {
      if (!!r.summary?.indoor !== !!run.summary?.indoor) return false;
      if (Math.abs(r.distanceM - run.distanceM) > run.distanceM * tolDist) return false;
      if (r.avgHr && run.avgHr && Math.abs(r.avgHr - run.avgHr) > tolHr) return false;
      if (r.maxHr && run.maxHr && Math.abs(r.maxHr - run.maxHr) > tolHr) return false;
      const theirs = start(r);
      return !mine || !theirs || metres(mine, theirs) <= tolM;
    })
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}
