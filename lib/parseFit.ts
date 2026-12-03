import { Decoder, Stream } from "@garmin/fitsdk";
import { summarizeRows, type Row } from "./parseRun";
import type { RunSummary } from "./types";
import { sportFromTag } from "./sessionMeta";

// Parses Garmin/ANT .fit files (e.g. HealthFit exports). Uses the official
// Garmin FIT SDK to decode, then maps record/lap messages into the same Row
// shape the CSV parser produces, so all downstream metrics are shared.

type FitRecord = {
  timestamp?: Date;
  distance?: number; // meters
  speed?: number; // m/s
  enhancedSpeed?: number;
  heartRate?: number;
  cadence?: number; // rpm (per leg for running)
  fractionalCadence?: number;
  altitude?: number;
  enhancedAltitude?: number;
  power?: number;
  stepLength?: number; // mm
  verticalOscillation?: number; // mm
  stanceTime?: number; // ms
  positionLat?: number; // semicircles
  positionLong?: number;
};

const SEMI_TO_DEG = 180 / 2 ** 31;

type FitLap = {
  startTime?: Date;
  timestamp?: Date; // end of lap
  intensity?: string | number; // 'active' | 'rest' | 'warmup' | 'cooldown'
};

export type FitMessages = {
  recordMesgs?: FitRecord[];
  lapMesgs?: FitLap[];
  sessionMesgs?: { sport?: string | number; subSport?: string | number }[];
  sportMesgs?: { sport?: string | number; subSport?: string | number }[];
};

// Treadmill/indoor runs: pace comes from the wrist, not GPS, so it's an estimate.
export function fitIndoor(messages: FitMessages): boolean {
  const raw = messages.sessionMesgs?.[0]?.subSport ?? messages.sportMesgs?.[0]?.subSport;
  return /indoor|treadmill/i.test(String(raw ?? ""));
}

// The file's sport tag. Lives on the session message; older/partial files fall
// back to the sport message. Untagged (CSV-era) files are runs.
export function fitSport(messages: FitMessages) {
  const raw = messages.sessionMesgs?.[0]?.sport ?? messages.sportMesgs?.[0]?.sport;
  return sportFromTag(raw == null ? null : String(raw));
}

function intensityLabel(v: string | number | undefined): string {
  if (v === undefined || v === null) return "";
  const s = String(v).toLowerCase();
  if (s === "rest") return "recovery";
  if (["active", "warmup", "cooldown", "recovery"].includes(s)) return s;
  return s; // unknown -> pass through
}

// Pure mapping from decoded FIT messages to time-samples. Exported for testing.
export function fitMessagesToRows(messages: FitMessages): Row[] {
  const records = (messages.recordMesgs ?? []).filter((r) => r.timestamp);
  if (records.length === 0) return [];

  records.sort((a, b) => (a.timestamp!.getTime() - b.timestamp!.getTime()));
  const start = records[0].timestamp!.getTime();

  // Build lap windows [start, end, intensity, number].
  const laps = (messages.lapMesgs ?? [])
    .filter((l) => l.startTime || l.timestamp)
    .map((l, i) => ({
      num: i + 1,
      start: (l.startTime ?? l.timestamp)!.getTime(),
      end: l.timestamp ? l.timestamp.getTime() : Infinity,
      intensity: intensityLabel(l.intensity),
    }));

  const lapFor = (t: number) => {
    for (const l of laps) if (t >= l.start && t <= l.end) return l;
    return null;
  };

  // FIT running cadence is per-leg (~80-90). Detect if the file already stores
  // full steps/min and normalize back to per-leg so the ×2 display is correct.
  const rawCads = records
    .map((r) => (r.cadence ?? 0) + (r.fractionalCadence ?? 0))
    .filter((c) => c > 0)
    .sort((a, b) => a - b);
  const medianCad = rawCads.length ? rawCads[Math.floor(rawCads.length / 2)] : 0;
  const cadenceFactor = medianCad > 120 ? 0.5 : 1;

  // Apple Watch indoor runs store garbage record speed (~16.7 m/s) while the
  // distance series is right. If the median speed disagrees with distance/time
  // by >50%, derive speed from distance over a ±5-sample window instead.
  const sec = (i: number) => records[i].timestamp!.getTime() / 1000;
  const last = records.length - 1;
  const totalDist = records[last].distance ?? 0;
  const avgSpeed = last > 0 ? totalDist / (sec(last) - sec(0)) : 0;
  const speeds = records
    .map((r) => r.enhancedSpeed ?? r.speed)
    .filter((s): s is number => s != null && s > 0)
    .sort((a, b) => a - b);
  const medianSpeed = speeds.length ? speeds[Math.floor(speeds.length / 2)] : 0;
  const speedBroken =
    avgSpeed > 0 && (medianSpeed === 0 || Math.abs(medianSpeed / avgSpeed - 1) > 0.5);
  const derivedSpeed = (i: number) => {
    const a = Math.max(0, i - 5), b = Math.min(last, i + 5);
    const da = records[a].distance, db = records[b].distance;
    const dt = sec(b) - sec(a);
    return da != null && db != null && dt > 0 ? (db - da) / dt : null;
  };

  return records.map((r, i) => {
    const t = r.timestamp!.getTime();
    const lap = lapFor(t);
    const cadRaw = r.cadence != null ? r.cadence + (r.fractionalCadence ?? 0) : null;
    return {
      iso: r.timestamp!.toISOString(),
      hr: r.heartRate ?? null,
      power: r.power ?? null,
      cadence: cadRaw != null ? cadRaw * cadenceFactor : null,
      elev: r.enhancedAltitude ?? r.altitude ?? null,
      dist: r.distance ?? null,
      speed: speedBroken ? derivedSpeed(i) : r.enhancedSpeed ?? r.speed ?? null,
      stride: r.stepLength ?? null,
      vo: r.verticalOscillation ?? null,
      gct: r.stanceTime ?? null,
      lap: lap ? lap.num : null,
      intensity: lap ? lap.intensity : "",
      since: (t - start) / 1000,
      lat: r.positionLat != null ? r.positionLat * SEMI_TO_DEG : null,
      lng: r.positionLong != null ? r.positionLong * SEMI_TO_DEG : null,
    } satisfies Row;
  });
}

export function parseRunFit(buffer: Buffer | Uint8Array): RunSummary {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const stream = Stream.fromByteArray(bytes);
  const decoder = new Decoder(stream);
  if (!decoder.isFIT()) {
    throw new Error("This doesn't look like a valid .fit file.");
  }
  const { messages } = decoder.read({
    convertTypesToStrings: true,
    convertDateTimesToDates: true,
  });

  const rows = fitMessagesToRows(messages as FitMessages);
  if (rows.length === 0) {
    throw new Error("No GPS/record data found in this .fit file.");
  }
  const m = messages as FitMessages;
  return { ...summarizeRows(rows), sport: fitSport(m), ...(fitIndoor(m) && { indoor: true }) };
}
