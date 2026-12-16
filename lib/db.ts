import { Pool } from "pg";
import type {
  RunRow,
  RunSummary,
  Goal,
  GoalStatus,
  ChatMessage,
  User,
  HrZone,
  MacroPlan,
  WeeklyPlan,
  Plan,
  GymSession,
  GymSummary,
  GymType,
  GymExercise,
  LthrTest,
  HealthMetric,
  HealthMetricInput,
  ExerciseMedia,
} from "./types";
import { encryptSecret, decryptSecret } from "./secrets";

// Single shared pool. On serverless platforms (Vercel) this is created per
// instance; point DATABASE_URL at a pooled connection string (e.g. Neon's
// -pooler host) for best results.
declare global {
  // eslint-disable-next-line no-var
  var _pgPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var _schemaReady: Promise<void> | undefined;
}

function pool(): Pool {
  if (!global._pgPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        "DATABASE_URL is not set. Add a Postgres connection string to .env.local."
      );
    }
    global._pgPool = new Pool({
      connectionString,
      // Most hosted Postgres (Neon/Supabase/Railway) require TLS. Allow opting
      // out for a plain local server via DATABASE_SSL=disable.
      ssl:
        process.env.DATABASE_SSL === "disable"
          ? undefined
          : /localhost|127\.0\.0\.1/.test(connectionString)
          ? undefined
          : { rejectUnauthorized: false },
      max: 10,
    });
  }
  return global._pgPool;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    email         TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name          TEXT,
    max_hr        INTEGER,
    hr_zones      JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE users ADD COLUMN IF NOT EXISTS max_hr INTEGER;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS lactate_threshold_hr INTEGER;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS hr_zones JSONB;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS drive_folder_id TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS drive_last_sync TIMESTAMPTZ;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS coach_model TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS lthr_test_interval_weeks INTEGER;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS anthropic_api_key_enc TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS nvidia_api_key_enc TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_name_runs BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS garmin_token_enc TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS garmin_last_sync TIMESTAMPTZ;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS health_sheet_id TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS home_lat DOUBLE PRECISION;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS home_lng DOUBLE PRECISION;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS coach_tone TEXT;

  CREATE TABLE IF NOT EXISTS health_metrics (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date            DATE NOT NULL,
    active_kcal     INTEGER,
    resting_kcal    INTEGER,
    resting_hr      INTEGER,
    hrv             INTEGER,
    steps           INTEGER,
    vo2_max         DOUBLE PRECISION,
    exercise_min    INTEGER,
    stand_hours     INTEGER,
    sleep_min       INTEGER,
    in_bed_min      INTEGER,
    sleep_core_min  INTEGER,
    sleep_deep_min  INTEGER,
    sleep_rem_min   INTEGER,
    sleep_awake_min INTEGER,
    weight_kg       NUMERIC(5,1),
    body_fat_pct    DOUBLE PRECISION,
    notes           TEXT,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, date)
  );
  ALTER TABLE health_metrics ADD COLUMN IF NOT EXISTS notes TEXT;
  CREATE INDEX IF NOT EXISTS health_metrics_user_idx ON health_metrics(user_id, date DESC);

  CREATE TABLE IF NOT EXISTS lthr_tests (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tested_on   DATE NOT NULL,
    lthr        INTEGER NOT NULL,
    max_hr      INTEGER,
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS lthr_tests_user_idx ON lthr_tests(user_id, tested_on DESC);

  -- body_metrics (manual resting HR / weight log) folded into health_metrics:
  -- one-time idempotent migration, then the table is dropped for good. Existing
  -- health values (device-measured, from the sheet) win over the manual log.
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'body_metrics') THEN
      INSERT INTO health_metrics (user_id, date, resting_hr, weight_kg, notes)
      SELECT user_id, recorded_on,
             (array_remove(array_agg(resting_hr ORDER BY id DESC), NULL))[1],
             (array_remove(array_agg(weight_kg  ORDER BY id DESC), NULL))[1],
             (array_remove(array_agg(notes      ORDER BY id DESC), NULL))[1]
      FROM body_metrics
      GROUP BY user_id, recorded_on
      ON CONFLICT (user_id, date) DO UPDATE SET
        resting_hr = COALESCE(health_metrics.resting_hr, EXCLUDED.resting_hr),
        weight_kg  = COALESCE(health_metrics.weight_kg,  EXCLUDED.weight_kg),
        notes      = COALESCE(health_metrics.notes,      EXCLUDED.notes);
      DROP TABLE body_metrics;
    END IF;
  END $$;

  CREATE TABLE IF NOT EXISTS runs (
    id            SERIAL PRIMARY KEY,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    started_at    TIMESTAMPTZ NOT NULL,
    distance_m    DOUBLE PRECISION NOT NULL,
    duration_s    DOUBLE PRECISION NOT NULL,
    avg_pace_s    DOUBLE PRECISION NOT NULL,
    avg_hr        DOUBLE PRECISION,
    max_hr        DOUBLE PRECISION,
    avg_cadence   DOUBLE PRECISION,
    avg_power     DOUBLE PRECISION,
    elev_gain_m   DOUBLE PRECISION NOT NULL,
    summary_json  JSONB NOT NULL,
    source_file_id TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE runs ADD COLUMN IF NOT EXISTS source_file_id TEXT;
  ALTER TABLE runs ADD COLUMN IF NOT EXISTS sport TEXT NOT NULL DEFAULT 'running';
  CREATE INDEX IF NOT EXISTS runs_user_started_idx ON runs(user_id, started_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS runs_user_source_idx
    ON runs(user_id, source_file_id) WHERE source_file_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS goals (
    id                SERIAL PRIMARY KEY,
    user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title             TEXT NOT NULL,
    race_type         TEXT NOT NULL,
    target_distance_m DOUBLE PRECISION,
    target_time_s     DOUBLE PRECISION,
    target_date       TEXT,
    notes             TEXT,
    status            TEXT NOT NULL DEFAULT 'active',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE goals ADD COLUMN IF NOT EXISTS projected_time_s DOUBLE PRECISION;
  ALTER TABLE goals ADD COLUMN IF NOT EXISTS result_run_id INTEGER;
  ALTER TABLE goals ADD COLUMN IF NOT EXISTS result_time_s DOUBLE PRECISION;
  ALTER TABLE goals ADD COLUMN IF NOT EXISTS raced_on DATE;
  CREATE INDEX IF NOT EXISTS goals_user_idx ON goals(user_id);

  CREATE TABLE IF NOT EXISTS plans (
    user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    macro_json  JSONB,
    weekly_json JSONB,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS messages (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS messages_user_idx ON messages(user_id, id);

  CREATE TABLE IF NOT EXISTS gym_sessions (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    type           TEXT NOT NULL,
    started_at     TIMESTAMPTZ NOT NULL,
    duration_s     DOUBLE PRECISION NOT NULL,
    rpe            INTEGER,
    avg_hr         DOUBLE PRECISION,
    max_hr         DOUBLE PRECISION,
    calories       DOUBLE PRECISION,
    notes          TEXT,
    summary_json   JSONB NOT NULL,
    source_file_id TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS gym_user_started_idx ON gym_sessions(user_id, started_at DESC);
  ALTER TABLE gym_sessions ADD COLUMN IF NOT EXISTS exercises_json JSONB;
  ALTER TABLE gym_sessions ADD COLUMN IF NOT EXISTS strong_link TEXT;

  -- Resolved exercise media from AscendAPI, cached so a movement's video/gif and
  -- muscle data are fetched once and reused across every session and plan that
  -- names it. Global (not per-user): exercise reference data is the same for
  -- everyone, and this app has one athlete. Keyed by exerciseKey(name).
  CREATE TABLE IF NOT EXISTS exercise_catalog (
    key TEXT PRIMARY KEY,
    exercise_id TEXT,
    source TEXT NOT NULL,
    matched_name TEXT,
    video_url TEXT,
    gif_url TEXT,
    image_url TEXT,
    target_muscles JSONB NOT NULL DEFAULT '[]'::jsonb,
    secondary_muscles JSONB NOT NULL DEFAULT '[]'::jsonb,
    body_parts JSONB NOT NULL DEFAULT '[]'::jsonb,
    equipments JSONB NOT NULL DEFAULT '[]'::jsonb,
    instructions JSONB NOT NULL DEFAULT '[]'::jsonb,
    overview TEXT,
    verified BOOLEAN NOT NULL DEFAULT false,
    resolved_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE exercise_catalog ADD COLUMN IF NOT EXISTS video_checked BOOLEAN NOT NULL DEFAULT false;

  -- A local mirror of the classic ExerciseDB catalog (~1,500 real gym movements
  -- with GIFs, muscles and instructions). Synced once from the free host, then
  -- all matching / search / browse runs against this table — reliable and
  -- instant, instead of depending on that host's flaky, poorly-ranked search on
  -- every lookup. Global reference data.
  CREATE TABLE IF NOT EXISTS exercise_index (
    exercise_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    gif_url TEXT,
    target_muscles JSONB NOT NULL DEFAULT '[]'::jsonb,
    secondary_muscles JSONB NOT NULL DEFAULT '[]'::jsonb,
    body_parts JSONB NOT NULL DEFAULT '[]'::jsonb,
    equipments JSONB NOT NULL DEFAULT '[]'::jsonb,
    instructions JSONB NOT NULL DEFAULT '[]'::jsonb
  );

  -- Small key/value store for global app state (e.g. the exercise-catalog sync
  -- cursor + completion flag), so a sync that the flaky source interrupts can
  -- resume where it left off instead of starting over.
  CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  -- Rendered muscle diagrams, keyed by the exact muscle set + body they draw.
  -- The visualizer's free tier allows only 100 renders a MONTH, so each distinct
  -- diagram is fetched once and served from here forever after. Without this,
  -- ordinary browsing spends the month's quota and every session's diagram then
  -- fails until the quota resets.
  CREATE TABLE IF NOT EXISTS muscle_map_cache (
    key TEXT PRIMARY KEY,
    content_type TEXT NOT NULL,
    bytes BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

// Run schema creation once per process.
export function ensureSchema(): Promise<void> {
  if (!global._schemaReady) {
    global._schemaReady = pool()
      .query(SCHEMA)
      .then(() => undefined);
  }
  return global._schemaReady;
}

async function q<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  await ensureSchema();
  const res = await pool().query(text, params);
  return res.rows as T[];
}

// ---------- exercise catalog (AscendAPI media cache) ----------

function rowToExerciseMedia(r: Record<string, unknown>): ExerciseMedia {
  return {
    key: r.key as string,
    exerciseId: (r.exercise_id as string) ?? null,
    source: r.source as ExerciseMedia["source"],
    matchedName: (r.matched_name as string) ?? null,
    videoUrl: (r.video_url as string) ?? null,
    gifUrl: (r.gif_url as string) ?? null,
    imageUrl: (r.image_url as string) ?? null,
    targetMuscles: jsonField<string[]>(r.target_muscles) ?? [],
    secondaryMuscles: jsonField<string[]>(r.secondary_muscles) ?? [],
    bodyParts: jsonField<string[]>(r.body_parts) ?? [],
    equipments: jsonField<string[]>(r.equipments) ?? [],
    instructions: jsonField<string[]>(r.instructions) ?? [],
    overview: (r.overview as string) ?? null,
    verified: r.verified === true,
    videoChecked: r.video_checked === true,
    resolvedAt: new Date(r.resolved_at as string).toISOString(),
  };
}

export async function getExerciseMedia(key: string): Promise<ExerciseMedia | null> {
  const rows = await q(`SELECT * FROM exercise_catalog WHERE key = $1`, [key]);
  return rows[0] ? rowToExerciseMedia(rows[0]) : null;
}

// Batch cache read for a whole session or plan day, so rendering N exercises is
// one round-trip, not N.
export async function getExerciseMediaMany(
  keys: string[]
): Promise<Map<string, ExerciseMedia>> {
  if (keys.length === 0) return new Map();
  const rows = await q(`SELECT * FROM exercise_catalog WHERE key = ANY($1)`, [keys]);
  const out = new Map<string, ExerciseMedia>();
  for (const r of rows) {
    const m = rowToExerciseMedia(r);
    out.set(m.key, m);
  }
  return out;
}

export async function upsertExerciseMedia(m: ExerciseMedia): Promise<ExerciseMedia> {
  const rows = await q(
    `INSERT INTO exercise_catalog
       (key, exercise_id, source, matched_name, video_url, gif_url, image_url,
        target_muscles, secondary_muscles, body_parts, equipments, instructions,
        overview, verified, video_checked, resolved_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,
             $8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,$15, now())
     ON CONFLICT (key) DO UPDATE SET
       exercise_id = EXCLUDED.exercise_id,
       source = EXCLUDED.source,
       matched_name = EXCLUDED.matched_name,
       video_url = EXCLUDED.video_url,
       gif_url = EXCLUDED.gif_url,
       image_url = EXCLUDED.image_url,
       target_muscles = EXCLUDED.target_muscles,
       secondary_muscles = EXCLUDED.secondary_muscles,
       body_parts = EXCLUDED.body_parts,
       equipments = EXCLUDED.equipments,
       instructions = EXCLUDED.instructions,
       overview = EXCLUDED.overview,
       -- A confirmed/overridden match must survive a later automatic re-resolve.
       verified = (exercise_catalog.verified OR EXCLUDED.verified),
       video_checked = EXCLUDED.video_checked,
       resolved_at = now()
     RETURNING *`,
    [
      m.key,
      m.exerciseId,
      m.source,
      m.matchedName,
      m.videoUrl,
      m.gifUrl,
      m.imageUrl,
      JSON.stringify(m.targetMuscles),
      JSON.stringify(m.secondaryMuscles),
      JSON.stringify(m.bodyParts),
      JSON.stringify(m.equipments),
      JSON.stringify(m.instructions),
      m.overview,
      m.verified,
      m.videoChecked,
    ]
  );
  return rowToExerciseMedia(rows[0]);
}

// Cached matches that still need a v2 video check (the check hasn't run or
// failed), for the background backfill pass.
export async function listPendingVideoChecks(limit: number): Promise<ExerciseMedia[]> {
  const rows = await q(
    `SELECT * FROM exercise_catalog WHERE source = 'v1' AND video_checked = false LIMIT $1`,
    [limit]
  );
  return rows.map(rowToExerciseMedia);
}

export async function countPendingVideoChecks(): Promise<number> {
  const rows = await q<{ count: number }>(
    `SELECT count(*)::int AS count FROM exercise_catalog WHERE source = 'v1' AND video_checked = false`
  );
  return rows[0]?.count ?? 0;
}

// ---------- exercise index (local mirror of the ExerciseDB catalog) ----------

export type ExerciseIndexRow = {
  exerciseId: string;
  name: string;
  nameKey: string;
  gifUrl: string | null;
  targetMuscles: string[];
  secondaryMuscles: string[];
  bodyParts: string[];
  equipments: string[];
  instructions: string[];
};

function rowToIndex(r: Record<string, unknown>): ExerciseIndexRow {
  return {
    exerciseId: r.exercise_id as string,
    name: r.name as string,
    nameKey: r.name_key as string,
    gifUrl: (r.gif_url as string) ?? null,
    targetMuscles: jsonField<string[]>(r.target_muscles) ?? [],
    secondaryMuscles: jsonField<string[]>(r.secondary_muscles) ?? [],
    bodyParts: jsonField<string[]>(r.body_parts) ?? [],
    equipments: jsonField<string[]>(r.equipments) ?? [],
    instructions: jsonField<string[]>(r.instructions) ?? [],
  };
}

export async function countExerciseIndex(): Promise<number> {
  const rows = await q<{ count: number }>(`SELECT count(*)::int AS count FROM exercise_index`);
  return rows[0]?.count ?? 0;
}

export async function bulkUpsertExerciseIndex(rows: ExerciseIndexRow[]): Promise<void> {
  if (rows.length === 0) return;
  const CHUNK = 400;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK);
    const params: unknown[] = [];
    const tuples = slice
      .map((r, j) => {
        const b = j * 9;
        params.push(
          r.exerciseId,
          r.name,
          r.nameKey,
          r.gifUrl,
          JSON.stringify(r.targetMuscles),
          JSON.stringify(r.secondaryMuscles),
          JSON.stringify(r.bodyParts),
          JSON.stringify(r.equipments),
          JSON.stringify(r.instructions)
        );
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5}::jsonb,$${b + 6}::jsonb,$${b + 7}::jsonb,$${b + 8}::jsonb,$${b + 9}::jsonb)`;
      })
      .join(",");
    await q(
      `INSERT INTO exercise_index
         (exercise_id, name, name_key, gif_url, target_muscles, secondary_muscles, body_parts, equipments, instructions)
       VALUES ${tuples}
       ON CONFLICT (exercise_id) DO UPDATE SET
         name = EXCLUDED.name,
         name_key = EXCLUDED.name_key,
         gif_url = EXCLUDED.gif_url,
         target_muscles = EXCLUDED.target_muscles,
         secondary_muscles = EXCLUDED.secondary_muscles,
         body_parts = EXCLUDED.body_parts,
         equipments = EXCLUDED.equipments,
         instructions = EXCLUDED.instructions`,
      params
    );
  }
}

// Rows whose name contains any of the given words — a cheap pre-filter that
// hands a small pool to the in-memory scorer (the table is tiny, so a scan is
// nothing).
export async function searchExerciseIndex(words: string[], limit = 250): Promise<ExerciseIndexRow[]> {
  if (words.length === 0) return [];
  const patterns = words.map((w) => `%${w}%`);
  const rows = await q(
    `SELECT * FROM exercise_index WHERE name ILIKE ANY($1::text[]) LIMIT $2`,
    [patterns, limit]
  );
  return rows.map(rowToIndex);
}

export async function browseExerciseIndexByBodyPart(
  bodyPart: string,
  limit = 120
): Promise<ExerciseIndexRow[]> {
  const rows = await q(
    `SELECT * FROM exercise_index WHERE body_parts ? $1 ORDER BY name LIMIT $2`,
    [bodyPart, limit]
  );
  return rows.map(rowToIndex);
}

export async function getExerciseIndexById(id: string): Promise<ExerciseIndexRow | null> {
  const rows = await q(`SELECT * FROM exercise_index WHERE exercise_id = $1`, [id]);
  return rows[0] ? rowToIndex(rows[0]) : null;
}

// ---------- app state (key/value) ----------

export async function getAppState<T>(key: string): Promise<T | null> {
  const rows = await q<{ value: T }>(`SELECT value FROM app_state WHERE key = $1`, [key]);
  return rows[0] ? rows[0].value : null;
}

export async function setAppState<T>(key: string, value: T): Promise<void> {
  await q(
    `INSERT INTO app_state (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)]
  );
}

// ---------- muscle diagram cache ----------

// A rendered diagram is deterministic for its muscle set, so it only ever needs
// fetching once — see the table comment for why that matters.
export async function getMuscleMap(
  key: string
): Promise<{ bytes: Buffer; contentType: string } | null> {
  const rows = await q<{ bytes: Buffer; content_type: string }>(
    `SELECT bytes, content_type FROM muscle_map_cache WHERE key = $1`,
    [key]
  );
  return rows[0] ? { bytes: rows[0].bytes, contentType: rows[0].content_type } : null;
}

export async function putMuscleMap(
  key: string,
  contentType: string,
  bytes: Buffer
): Promise<void> {
  await q(
    `INSERT INTO muscle_map_cache (key, content_type, bytes)
     VALUES ($1, $2, $3)
     ON CONFLICT (key) DO NOTHING`,
    [key, contentType, bytes]
  );
}

// ---------- users ----------

function jsonField<T>(v: unknown): T | null {
  if (v === null || v === undefined) return null;
  return (typeof v === "string" ? JSON.parse(v) : v) as T;
}

function rowToUser(r: Record<string, unknown>): User {
  return {
    id: r.id as number,
    email: r.email as string,
    name: (r.name as string) ?? null,
    maxHr: r.max_hr === null || r.max_hr === undefined ? null : Number(r.max_hr),
    lactateThresholdHr:
      r.lactate_threshold_hr === null || r.lactate_threshold_hr === undefined
        ? null
        : Number(r.lactate_threshold_hr),
    hrZones: jsonField<HrZone[]>(r.hr_zones),
    driveFolderId: (r.drive_folder_id as string) ?? null,
    driveLastSync: r.drive_last_sync ? new Date(r.drive_last_sync as string).toISOString() : null,
    coachModel: (r.coach_model as string) ?? null,
    coachTone: (r.coach_tone as string) ?? null,
    // Never expose the key itself on the User object (it can be serialized to the
    // client); just whether one is stored, so the UI can show "key set".
    hasAnthropicKey: r.anthropic_api_key_enc != null,
    hasNvidiaKey: r.nvidia_api_key_enc != null,
    lthrTestIntervalWeeks:
      r.lthr_test_interval_weeks === null || r.lthr_test_interval_weeks === undefined
        ? null
        : Number(r.lthr_test_interval_weeks),
    autoNameRuns: r.auto_name_runs === true,
    garminConnected: r.garmin_token_enc != null,
    garminLastSync: r.garmin_last_sync
      ? new Date(r.garmin_last_sync as string).toISOString()
      : null,
    healthSheetId: (r.health_sheet_id as string) ?? null,
    home: r.home_lat != null && r.home_lng != null ? [Number(r.home_lat), Number(r.home_lng)] : null,
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

export async function setAutoNameRuns(userId: number, enabled: boolean): Promise<User> {
  const rows = await q(`UPDATE users SET auto_name_runs = $2 WHERE id = $1 RETURNING *`, [
    userId,
    enabled,
  ]);
  return rowToUser(rows[0]);
}

// Where suggested routes start; null = wherever most runs start.
export async function setHome(userId: number, home: [number, number] | null): Promise<User> {
  const rows = await q(`UPDATE users SET home_lat = $2, home_lng = $3 WHERE id = $1 RETURNING *`, [
    userId,
    home?.[0] ?? null,
    home?.[1] ?? null,
  ]);
  return rowToUser(rows[0]);
}

export async function setCoachTone(userId: number, tone: string): Promise<User> {
  const rows = await q(`UPDATE users SET coach_tone = $2 WHERE id = $1 RETURNING *`, [userId, tone]);
  return rowToUser(rows[0]);
}

export async function setCoachModel(userId: number, model: string | null): Promise<User> {
  const rows = await q(`UPDATE users SET coach_model = $2 WHERE id = $1 RETURNING *`, [
    userId,
    model,
  ]);
  return rowToUser(rows[0]);
}

// Store (encrypted) or clear the runner's own Anthropic API key. Pass null to
// remove it. The plaintext never touches the database — only the AES-GCM blob.
export async function setAnthropicApiKey(userId: number, plaintext: string | null): Promise<User> {
  const enc = plaintext ? encryptSecret(plaintext) : null;
  const rows = await q(`UPDATE users SET anthropic_api_key_enc = $2 WHERE id = $1 RETURNING *`, [
    userId,
    enc,
  ]);
  return rowToUser(rows[0]);
}

// Fetch and decrypt the runner's own Anthropic API key for server-side use
// (the chat route). Returns null if they haven't set one.
export async function getAnthropicApiKey(userId: number): Promise<string | null> {
  const rows = await q<{ anthropic_api_key_enc: string | null }>(
    `SELECT anthropic_api_key_enc FROM users WHERE id = $1`,
    [userId]
  );
  return decryptSecret(rows[0]?.anthropic_api_key_enc);
}

// Store (encrypted) or clear the runner's own NVIDIA API key. Without one they
// share the server's default key (and its rate limit).
export async function setNvidiaApiKey(userId: number, plaintext: string | null): Promise<User> {
  const enc = plaintext ? encryptSecret(plaintext) : null;
  const rows = await q(`UPDATE users SET nvidia_api_key_enc = $2 WHERE id = $1 RETURNING *`, [
    userId,
    enc,
  ]);
  return rowToUser(rows[0]);
}

// Fetch and decrypt the runner's own NVIDIA API key (null = use the server's).
export async function getNvidiaApiKey(userId: number): Promise<string | null> {
  const rows = await q<{ nvidia_api_key_enc: string | null }>(
    `SELECT nvidia_api_key_enc FROM users WHERE id = $1`,
    [userId]
  );
  return decryptSecret(rows[0]?.nvidia_api_key_enc);
}

export async function setLthrTestInterval(userId: number, weeks: number | null): Promise<User> {
  const rows = await q(
    `UPDATE users SET lthr_test_interval_weeks = $2 WHERE id = $1 RETURNING *`,
    [userId, weeks]
  );
  return rowToUser(rows[0]);
}

// ---------- lactate-threshold tests ----------

function rowToLthrTest(r: Record<string, unknown>): LthrTest {
  return {
    id: r.id as number,
    testedOn: new Date(r.tested_on as string).toISOString().slice(0, 10),
    lthr: Number(r.lthr),
    maxHr: r.max_hr === null || r.max_hr === undefined ? null : Number(r.max_hr),
    notes: (r.notes as string) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

export async function listLthrTests(userId: number): Promise<LthrTest[]> {
  const rows = await q(
    `SELECT * FROM lthr_tests WHERE user_id = $1 ORDER BY tested_on DESC, id DESC`,
    [userId]
  );
  return rows.map(rowToLthrTest);
}

export async function getLatestLthrTest(userId: number): Promise<LthrTest | null> {
  const rows = await q(
    `SELECT * FROM lthr_tests WHERE user_id = $1 ORDER BY tested_on DESC, id DESC LIMIT 1`,
    [userId]
  );
  return rows[0] ? rowToLthrTest(rows[0]) : null;
}

// Log a test result and adopt it as the runner's current LTHR (and max HR, if
// the test recorded one). Zones aren't regenerated automatically.
export async function insertLthrTest(
  userId: number,
  input: { testedOn: string; lthr: number; maxHr: number | null; notes: string | null }
): Promise<LthrTest> {
  const rows = await q(
    `INSERT INTO lthr_tests (user_id, tested_on, lthr, max_hr, notes)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [userId, input.testedOn, input.lthr, input.maxHr, input.notes]
  );
  await q(
    `UPDATE users
       SET lactate_threshold_hr = $2,
           max_hr = COALESCE($3, max_hr)
     WHERE id = $1`,
    [userId, input.lthr, input.maxHr]
  );
  return rowToLthrTest(rows[0]);
}

export async function deleteLthrTest(userId: number, id: number): Promise<boolean> {
  const rows = await q(
    `DELETE FROM lthr_tests WHERE id = $1 AND user_id = $2 RETURNING id`,
    [id, userId]
  );
  return rows.length > 0;
}

export async function setDriveFolder(userId: number, folderId: string | null): Promise<User> {
  const rows = await q(`UPDATE users SET drive_folder_id = $2 WHERE id = $1 RETURNING *`, [
    userId,
    folderId,
  ]);
  return rowToUser(rows[0]);
}

export async function touchDriveSync(userId: number): Promise<void> {
  await q(`UPDATE users SET drive_last_sync = now() WHERE id = $1`, [userId]);
}

export async function setHealthSheet(userId: number, sheetId: string | null): Promise<User> {
  const rows = await q(`UPDATE users SET health_sheet_id = $2 WHERE id = $1 RETURNING *`, [
    userId,
    sheetId,
  ]);
  return rowToUser(rows[0]);
}

// ---------- health metrics (HealthFit sheet sync) ----------

function rowToHealthMetric(r: Record<string, unknown>): HealthMetric {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: r.id as number,
    date: new Date(r.date as string).toISOString().slice(0, 10),
    activeKcal: n(r.active_kcal),
    restingKcal: n(r.resting_kcal),
    restingHr: n(r.resting_hr),
    hrv: n(r.hrv),
    steps: n(r.steps),
    vo2Max: n(r.vo2_max),
    exerciseMin: n(r.exercise_min),
    standHours: n(r.stand_hours),
    sleepMin: n(r.sleep_min),
    inBedMin: n(r.in_bed_min),
    sleepCoreMin: n(r.sleep_core_min),
    sleepDeepMin: n(r.sleep_deep_min),
    sleepRemMin: n(r.sleep_rem_min),
    sleepAwakeMin: n(r.sleep_awake_min),
    weightKg: n(r.weight_kg),
    bodyFatPct: n(r.body_fat_pct),
    notes: (r.notes as string) ?? null,
  };
}

// Merge days of values in bulk: nulls never overwrite existing data, so the
// Daily Metrics, Sleep, and Weight tabs can each contribute their own columns
// for the same date without clobbering each other. Batched multi-row inserts
// keep a full-history backfill to a handful of round trips (per-row upserts
// blew past the serverless time limit). Rows within one call MUST have unique
// dates — ON CONFLICT can't update the same row twice in one statement — the
// sheet sync merges per-date before calling. `notes` is never written here:
// it belongs to the manual log (logDailyHealth) only.
export async function upsertHealthMetrics(
  userId: number,
  metrics: HealthMetricInput[]
): Promise<void> {
  const CHUNK = 200; // 18 params/row → well under Postgres' 65k param cap
  for (let at = 0; at < metrics.length; at += CHUNK) {
    const chunk = metrics.slice(at, at + CHUNK);
    const params: unknown[] = [userId];
    const rows = chunk.map((m) => {
      const base = params.length;
      params.push(
        m.date,
        m.activeKcal,
        m.restingKcal,
        m.restingHr,
        m.hrv,
        m.steps,
        m.vo2Max,
        m.exerciseMin,
        m.standHours,
        m.sleepMin,
        m.inBedMin,
        m.sleepCoreMin,
        m.sleepDeepMin,
        m.sleepRemMin,
        m.sleepAwakeMin,
        m.weightKg,
        m.bodyFatPct
      );
      const ph = Array.from({ length: 17 }, (_, i) => `$${base + i + 1}`);
      return `($1, ${ph.join(",")})`;
    });
    await q(
      `INSERT INTO health_metrics (
         user_id, date, active_kcal, resting_kcal, resting_hr, hrv, steps, vo2_max,
         exercise_min, stand_hours, sleep_min, in_bed_min, sleep_core_min,
         sleep_deep_min, sleep_rem_min, sleep_awake_min, weight_kg, body_fat_pct
       ) VALUES ${rows.join(",")}
       ON CONFLICT (user_id, date) DO UPDATE SET
         active_kcal     = COALESCE(EXCLUDED.active_kcal,     health_metrics.active_kcal),
         resting_kcal    = COALESCE(EXCLUDED.resting_kcal,    health_metrics.resting_kcal),
         resting_hr      = COALESCE(EXCLUDED.resting_hr,      health_metrics.resting_hr),
         hrv             = COALESCE(EXCLUDED.hrv,             health_metrics.hrv),
         steps           = COALESCE(EXCLUDED.steps,           health_metrics.steps),
         vo2_max         = COALESCE(EXCLUDED.vo2_max,         health_metrics.vo2_max),
         exercise_min    = COALESCE(EXCLUDED.exercise_min,    health_metrics.exercise_min),
         stand_hours     = COALESCE(EXCLUDED.stand_hours,     health_metrics.stand_hours),
         sleep_min       = COALESCE(EXCLUDED.sleep_min,       health_metrics.sleep_min),
         in_bed_min      = COALESCE(EXCLUDED.in_bed_min,      health_metrics.in_bed_min),
         sleep_core_min  = COALESCE(EXCLUDED.sleep_core_min,  health_metrics.sleep_core_min),
         sleep_deep_min  = COALESCE(EXCLUDED.sleep_deep_min,  health_metrics.sleep_deep_min),
         sleep_rem_min   = COALESCE(EXCLUDED.sleep_rem_min,   health_metrics.sleep_rem_min),
         sleep_awake_min = COALESCE(EXCLUDED.sleep_awake_min, health_metrics.sleep_awake_min),
         weight_kg       = COALESCE(EXCLUDED.weight_kg,       health_metrics.weight_kg),
         body_fat_pct    = COALESCE(EXCLUDED.body_fat_pct,    health_metrics.body_fat_pct),
         updated_at      = now()`,
      params
    );
  }
}

export async function listHealthMetrics(userId: number, limit = 60): Promise<HealthMetric[]> {
  const rows = await q(
    `SELECT * FROM health_metrics WHERE user_id = $1 ORDER BY date DESC LIMIT $2`,
    [userId, limit]
  );
  return rows.map(rowToHealthMetric);
}

// Newest day carrying sheet-synced data. Steps/active energy only come from
// the HealthFit sheet, so manual logs (RHR, weight) can't mask a stalled sync.
export async function latestSyncedHealthDate(userId: number): Promise<string | null> {
  const rows = await q(
    `SELECT max(date)::text AS d FROM health_metrics
      WHERE user_id = $1 AND (steps IS NOT NULL OR active_kcal IS NOT NULL)`,
    [userId]
  );
  return (rows[0]?.d as string | null) ?? null;
}

// Manual daily log from the Profile page. Unlike the sheet sync, provided
// values OVERWRITE what's stored (the runner is correcting or adding a
// reading); fields left null keep their synced data.
export async function logDailyHealth(
  userId: number,
  input: { date: string; restingHr: number | null; weightKg: number | null; notes: string | null }
): Promise<HealthMetric> {
  const rows = await q(
    `INSERT INTO health_metrics (user_id, date, resting_hr, weight_kg, notes)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, date) DO UPDATE SET
       resting_hr = COALESCE(EXCLUDED.resting_hr, health_metrics.resting_hr),
       weight_kg  = COALESCE(EXCLUDED.weight_kg,  health_metrics.weight_kg),
       notes      = COALESCE(EXCLUDED.notes,      health_metrics.notes),
       updated_at = now()
     RETURNING *`,
    [userId, input.date, input.restingHr, input.weightKg, input.notes]
  );
  return rowToHealthMetric(rows[0]);
}

// Clear the manually-loggable fields for one day (the Profile list's delete).
// Other synced columns stay; if nothing else remains the row is dropped. Note
// a value that also lives in the sheet returns on the next sync.
export async function clearDailyHealthLog(userId: number, date: string): Promise<boolean> {
  const rows = await q(
    `UPDATE health_metrics
        SET resting_hr = NULL, weight_kg = NULL, notes = NULL, updated_at = now()
      WHERE user_id = $1 AND date = $2
      RETURNING id`,
    [userId, date]
  );
  await q(
    `DELETE FROM health_metrics
      WHERE user_id = $1 AND date = $2
        AND active_kcal IS NULL AND resting_kcal IS NULL AND hrv IS NULL
        AND steps IS NULL AND vo2_max IS NULL AND exercise_min IS NULL
        AND stand_hours IS NULL AND sleep_min IS NULL AND in_bed_min IS NULL
        AND sleep_core_min IS NULL AND sleep_deep_min IS NULL
        AND sleep_rem_min IS NULL AND sleep_awake_min IS NULL
        AND body_fat_pct IS NULL`,
    [userId, date]
  );
  return rows.length > 0;
}

// ---------- Garmin Connect ----------

// Store (encrypted) or clear the Garmin session token JSON. Only the AES-GCM
// blob is persisted — never the runner's Garmin password.
export async function setGarminToken(userId: number, tokenJson: string | null): Promise<User> {
  const enc = tokenJson ? encryptSecret(tokenJson) : null;
  const rows = await q(`UPDATE users SET garmin_token_enc = $2 WHERE id = $1 RETURNING *`, [
    userId,
    enc,
  ]);
  return rowToUser(rows[0]);
}

// Decrypt the stored Garmin session token JSON (or null if not connected).
export async function getGarminToken(userId: number): Promise<string | null> {
  const rows = await q<{ garmin_token_enc: string | null }>(
    `SELECT garmin_token_enc FROM users WHERE id = $1`,
    [userId]
  );
  return decryptSecret(rows[0]?.garmin_token_enc);
}

export async function touchGarminSync(userId: number): Promise<void> {
  await q(`UPDATE users SET garmin_last_sync = now() WHERE id = $1`, [userId]);
}

export async function getImportedFileIds(userId: number): Promise<Set<string>> {
  const rows = await q<{ source_file_id: string }>(
    `SELECT source_file_id FROM runs WHERE user_id = $1 AND source_file_id IS NOT NULL`,
    [userId]
  );
  return new Set(rows.map((r) => r.source_file_id));
}

// Start times (to the second) of existing runs, used to avoid importing a run
// that was already added by another source.
export async function getRunStartKeys(userId: number): Promise<Set<string>> {
  const rows = await q<{ started_at: string }>(
    `SELECT started_at FROM runs WHERE user_id = $1`,
    [userId]
  );
  return new Set(rows.map((r) => new Date(r.started_at).toISOString().slice(0, 19)));
}

export async function updateUserHr(
  userId: number,
  maxHr: number | null,
  lactateThresholdHr: number | null,
  hrZones: HrZone[] | null
): Promise<User> {
  const rows = await q(
    `UPDATE users SET max_hr = $2, lactate_threshold_hr = $3, hr_zones = $4 WHERE id = $1 RETURNING *`,
    [userId, maxHr, lactateThresholdHr, hrZones ? JSON.stringify(hrZones) : null]
  );
  return rowToUser(rows[0]);
}

export async function createUser(
  email: string,
  passwordHash: string,
  name: string | null
): Promise<User> {
  const rows = await q(
    `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING *`,
    [email.toLowerCase(), passwordHash, name]
  );
  return rowToUser(rows[0]);
}

export async function getUserByEmail(
  email: string
): Promise<(User & { passwordHash: string }) | null> {
  const rows = await q(`SELECT * FROM users WHERE email = $1`, [email.toLowerCase()]);
  if (!rows[0]) return null;
  return { ...rowToUser(rows[0]), passwordHash: rows[0].password_hash as string };
}

export async function getUserById(id: number): Promise<User | null> {
  const rows = await q(`SELECT * FROM users WHERE id = $1`, [id]);
  return rows[0] ? rowToUser(rows[0]) : null;
}

// With the stored hash, for verifying the current password on password change.
export async function getUserWithHashById(
  id: number
): Promise<(User & { passwordHash: string }) | null> {
  const rows = await q(`SELECT * FROM users WHERE id = $1`, [id]);
  if (!rows[0]) return null;
  return { ...rowToUser(rows[0]), passwordHash: rows[0].password_hash as string };
}

export async function updateUserAccount(
  userId: number,
  name: string | null,
  email: string
): Promise<User> {
  const rows = await q(
    `UPDATE users SET name = $2, email = $3 WHERE id = $1 RETURNING *`,
    [userId, name, email.toLowerCase()]
  );
  return rowToUser(rows[0]);
}

export async function updateUserPassword(userId: number, passwordHash: string): Promise<void> {
  await q(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, passwordHash]);
}

export async function countUsers(): Promise<number> {
  const rows = await q<{ count: string }>(`SELECT COUNT(*)::int AS count FROM users`);
  return Number(rows[0].count);
}

// ---------- runs ----------

function rowToRun(r: Record<string, unknown>): RunRow {
  const summary = (typeof r.summary_json === "string"
    ? JSON.parse(r.summary_json as string)
    : r.summary_json) as RunSummary;
  return {
    id: r.id as number,
    sport: ((r.sport as string) || "running") as RunRow["sport"],
    name: r.name as string,
    startedAt: new Date(r.started_at as string).toISOString(),
    distanceM: Number(r.distance_m),
    durationSec: Number(r.duration_s),
    avgPaceSecPerKm: Number(r.avg_pace_s),
    avgHr: r.avg_hr === null ? null : Number(r.avg_hr),
    maxHr: r.max_hr === null ? null : Number(r.max_hr),
    avgCadence: r.avg_cadence === null ? null : Number(r.avg_cadence),
    avgPower: r.avg_power === null ? null : Number(r.avg_power),
    elevGainM: Number(r.elev_gain_m),
    summary,
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

export async function insertRun(
  userId: number,
  name: string,
  summary: RunSummary,
  sourceFileId: string | null = null
): Promise<RunRow> {
  const rows = await q(
    `INSERT INTO runs (user_id, name, started_at, distance_m, duration_s, avg_pace_s,
       avg_hr, max_hr, avg_cadence, avg_power, elev_gain_m, summary_json, source_file_id, sport)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [
      userId,
      name,
      summary.startedAt,
      summary.distanceM,
      summary.durationSec,
      summary.avgPaceSecPerKm,
      summary.avgHr,
      summary.maxHr,
      summary.avgCadence,
      summary.avgPower,
      summary.elevGainM,
      JSON.stringify(summary),
      sourceFileId,
      summary.sport ?? "running",
    ]
  );
  return rowToRun(rows[0]);
}

// Upload dedupe: find the run starting at the same second (the same key the
// Drive/Garmin sync importers use), plus how many samples it stored — so the
// caller can decide whether the incoming file carries more data. Matched in
// JS (not SQL) so naive-vs-UTC timestamp interpretation stays consistent with
// getRunStartKeys().
export async function findRunByStart(
  userId: number,
  startedAt: string
): Promise<{ id: number; name: string; sampleCount: number } | null> {
  const key = new Date(startedAt).toISOString().slice(0, 19);
  const rows = await q<{ id: number; name: string; started_at: string; sample_count: number | null }>(
    `SELECT id, name, started_at, (summary_json->>'sampleCount')::int AS sample_count
     FROM runs WHERE user_id = $1`,
    [userId]
  );
  for (const r of rows) {
    if (new Date(r.started_at).toISOString().slice(0, 19) === key) {
      return { id: r.id, name: r.name, sampleCount: r.sample_count ?? 0 };
    }
  }
  return null;
}

// Replace a stored run's metrics with a richer version of the same run (e.g.
// a FIT upload for a run first imported from a summary-only activities.csv).
// Keeps the existing name unless a new one is passed.
export async function updateRunSummary(
  userId: number,
  id: number,
  name: string | null,
  summary: RunSummary
): Promise<RunRow | null> {
  const rows = await q(
    `UPDATE runs SET
       name = COALESCE($3, name),
       started_at = $4, distance_m = $5, duration_s = $6, avg_pace_s = $7,
       avg_hr = $8, max_hr = $9, avg_cadence = $10, avg_power = $11,
       elev_gain_m = $12, summary_json = $13
     WHERE id = $2 AND user_id = $1 RETURNING *`,
    [
      userId,
      id,
      name,
      summary.startedAt,
      summary.distanceM,
      summary.durationSec,
      summary.avgPaceSecPerKm,
      summary.avgHr,
      summary.maxHr,
      summary.avgCadence,
      summary.avgPower,
      summary.elevGainM,
      JSON.stringify(summary),
    ]
  );
  return rows[0] ? rowToRun(rows[0]) : null;
}

// Only actual runs: everything that computes stats, load, PRs or coach context
// goes through here, so walks/rides never leak into running numbers.
export async function listRuns(userId: number): Promise<RunRow[]> {
  const rows = await q(
    `SELECT * FROM runs WHERE user_id = $1 AND sport = 'running' ORDER BY started_at DESC`,
    [userId]
  );
  return rows.map(rowToRun);
}

// Walks, rides, swims, rows — same table and detail page, shown in History only.
export async function listCrossTraining(userId: number): Promise<RunRow[]> {
  const rows = await q(
    `SELECT * FROM runs WHERE user_id = $1 AND sport <> 'running' ORDER BY started_at DESC`,
    [userId]
  );
  return rows.map(rowToRun);
}

export async function getRun(userId: number, id: number): Promise<RunRow | null> {
  const rows = await q(`SELECT * FROM runs WHERE id = $1 AND user_id = $2`, [id, userId]);
  return rows[0] ? rowToRun(rows[0]) : null;
}

export async function deleteRun(userId: number, id: number): Promise<void> {
  await q(`DELETE FROM runs WHERE id = $1 AND user_id = $2`, [id, userId]);
}

export async function renameRun(
  userId: number,
  id: number,
  name: string
): Promise<RunRow | null> {
  const rows = await q(
    `UPDATE runs SET name = $3 WHERE id = $2 AND user_id = $1 RETURNING *`,
    [userId, id, name]
  );
  return rows[0] ? rowToRun(rows[0]) : null;
}

// ---------- gym / strength sessions ----------

function rowToGymSession(r: Record<string, unknown>): GymSession {
  return {
    id: r.id as number,
    name: r.name as string,
    type: r.type as GymType,
    startedAt: new Date(r.started_at as string).toISOString(),
    durationSec: Number(r.duration_s),
    rpe: r.rpe === null || r.rpe === undefined ? null : Number(r.rpe),
    avgHr: r.avg_hr === null || r.avg_hr === undefined ? null : Number(r.avg_hr),
    maxHr: r.max_hr === null || r.max_hr === undefined ? null : Number(r.max_hr),
    calories: r.calories === null || r.calories === undefined ? null : Number(r.calories),
    notes: (r.notes as string) ?? null,
    summary: jsonField<GymSummary>(r.summary_json) as GymSummary,
    exercises: jsonField<GymExercise[]>(r.exercises_json),
    strongLink: (r.strong_link as string) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

export async function insertGymSession(
  userId: number,
  fields: {
    name: string;
    type: GymType;
    rpe: number | null;
    notes: string | null;
    exercises?: GymExercise[] | null;
    strongLink?: string | null;
  },
  summary: GymSummary,
  sourceFileId: string | null = null
): Promise<GymSession> {
  const rows = await q(
    `INSERT INTO gym_sessions (user_id, name, type, started_at, duration_s, rpe,
       avg_hr, max_hr, calories, notes, summary_json, source_file_id,
       exercises_json, strong_link)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [
      userId,
      fields.name,
      fields.type,
      summary.startedAt,
      summary.durationSec,
      fields.rpe,
      summary.avgHr,
      summary.maxHr,
      summary.calories,
      fields.notes,
      JSON.stringify(summary),
      sourceFileId,
      fields.exercises ? JSON.stringify(fields.exercises) : null,
      fields.strongLink ?? null,
    ]
  );
  return rowToGymSession(rows[0]);
}

// Nearest gym session to `startedAt` on the same day (±3h slack for the
// timezone skew between watch files stored in UTC and pasted local times).
// Used to match a pasted Strong workout to an already-imported watch session.
export async function findGymSessionNear(
  userId: number,
  startedAt: string
): Promise<GymSession | null> {
  const day = startedAt.slice(0, 10);
  const rows = await q(
    `SELECT * FROM gym_sessions
     WHERE user_id = $1
       AND started_at >= $2::timestamp - interval '3 hours'
       AND started_at <  $2::timestamp + interval '27 hours'
     ORDER BY ABS(EXTRACT(EPOCH FROM (started_at - $3::timestamp))) ASC
     LIMIT 1`,
    [userId, `${day}T00:00:00`, startedAt]
  );
  return rows[0] ? rowToGymSession(rows[0]) : null;
}

// A paste-created session near `startedAt` that has exercises but no watch
// data yet — the merge target when the watch file arrives second.
export async function findGymSessionAwaitingWatchData(
  userId: number,
  startedAt: string
): Promise<GymSession | null> {
  const day = startedAt.slice(0, 10);
  const rows = await q(
    `SELECT * FROM gym_sessions
     WHERE user_id = $1
       AND exercises_json IS NOT NULL
       AND source_file_id IS NULL
       AND avg_hr IS NULL
       AND started_at >= $2::timestamp - interval '3 hours'
       AND started_at <  $2::timestamp + interval '27 hours'
     ORDER BY ABS(EXTRACT(EPOCH FROM (started_at - $3::timestamp))) ASC
     LIMIT 1`,
    [userId, `${day}T00:00:00`, startedAt]
  );
  return rows[0] ? rowToGymSession(rows[0]) : null;
}

// Attach (or replace — re-pasting is how you edit) pasted exercises on an
// existing session. The Strong title wins over filename-derived names/types.
export async function setGymSessionExercises(
  userId: number,
  id: number,
  fields: { name: string; type: GymType; exercises: GymExercise[]; strongLink: string | null }
): Promise<GymSession | null> {
  const rows = await q(
    `UPDATE gym_sessions
     SET name = $3, type = $4, exercises_json = $5,
         strong_link = COALESCE($6, strong_link)
     WHERE user_id = $1 AND id = $2 RETURNING *`,
    [userId, id, fields.name, fields.type, JSON.stringify(fields.exercises), fields.strongLink]
  );
  return rows[0] ? rowToGymSession(rows[0]) : null;
}

// Fill in the watch-only fields (timing, HR, calories) on a paste-created
// session once the watch file for the same workout shows up.
export async function mergeWatchDataIntoGymSession(
  userId: number,
  id: number,
  summary: GymSummary,
  sourceFileId: string | null
): Promise<GymSession | null> {
  const rows = await q(
    `UPDATE gym_sessions
     SET started_at = $3, duration_s = $4, avg_hr = $5, max_hr = $6,
         calories = $7, summary_json = $8,
         rpe = COALESCE($9, rpe),
         source_file_id = COALESCE($10, source_file_id)
     WHERE user_id = $1 AND id = $2 RETURNING *`,
    [
      userId,
      id,
      summary.startedAt,
      summary.durationSec,
      summary.avgHr,
      summary.maxHr,
      summary.calories,
      JSON.stringify(summary),
      summary.rpe,
      sourceFileId,
    ]
  );
  return rows[0] ? rowToGymSession(rows[0]) : null;
}

export async function listGymSessions(userId: number): Promise<GymSession[]> {
  const rows = await q(
    `SELECT * FROM gym_sessions WHERE user_id = $1 ORDER BY started_at DESC`,
    [userId]
  );
  return rows.map(rowToGymSession);
}

export async function getGymSession(userId: number, id: number): Promise<GymSession | null> {
  const rows = await q(`SELECT * FROM gym_sessions WHERE id = $1 AND user_id = $2`, [id, userId]);
  return rows[0] ? rowToGymSession(rows[0]) : null;
}

export async function deleteGymSession(userId: number, id: number): Promise<void> {
  await q(`DELETE FROM gym_sessions WHERE id = $1 AND user_id = $2`, [id, userId]);
}

// Drive file ids already imported as gym sessions (to skip on re-sync).
export async function getImportedGymFileIds(userId: number): Promise<Set<string>> {
  const rows = await q<{ source_file_id: string }>(
    `SELECT source_file_id FROM gym_sessions WHERE user_id = $1 AND source_file_id IS NOT NULL`,
    [userId]
  );
  return new Set(rows.map((r) => r.source_file_id));
}

// Start times (to the second) of existing gym sessions, for start-time dedupe.
export async function getGymStartKeys(userId: number): Promise<Set<string>> {
  const rows = await q<{ started_at: string }>(
    `SELECT started_at FROM gym_sessions WHERE user_id = $1`,
    [userId]
  );
  return new Set(rows.map((r) => new Date(r.started_at).toISOString().slice(0, 19)));
}

// ---------- goals (multiple per user) ----------

function rowToGoal(r: Record<string, unknown>): Goal {
  return {
    id: r.id as number,
    title: r.title as string,
    raceType: r.race_type as string,
    targetDistanceM: r.target_distance_m === null ? null : Number(r.target_distance_m),
    targetTimeSec: r.target_time_s === null ? null : Number(r.target_time_s),
    targetDate: (r.target_date as string) ?? null,
    projectedTimeSec:
      r.projected_time_s === null || r.projected_time_s === undefined
        ? null
        : Number(r.projected_time_s),
    notes: (r.notes as string) ?? null,
    status: (r.status as GoalStatus) ?? "active",
    resultRunId:
      r.result_run_id === null || r.result_run_id === undefined ? null : Number(r.result_run_id),
    resultTimeSec:
      r.result_time_s === null || r.result_time_s === undefined ? null : Number(r.result_time_s),
    racedOn: r.raced_on ? new Date(r.raced_on as string).toISOString().slice(0, 10) : null,
    createdAt: new Date(r.created_at as string).toISOString(),
    updatedAt: new Date(r.updated_at as string).toISOString(),
  };
}

export type GoalInput = {
  title: string;
  raceType: string;
  targetDistanceM: number | null;
  targetTimeSec: number | null;
  targetDate: string | null;
  notes: string | null;
  status?: GoalStatus;
};

// Active goals first, then by soonest target date.
export async function listGoals(userId: number): Promise<Goal[]> {
  const rows = await q(
    `SELECT * FROM goals WHERE user_id = $1
     ORDER BY (status = 'active') DESC,
              target_date ASC NULLS LAST,
              created_at ASC`,
    [userId]
  );
  return rows.map(rowToGoal);
}

export async function getGoalById(userId: number, id: number): Promise<Goal | null> {
  const rows = await q(`SELECT * FROM goals WHERE id = $1 AND user_id = $2`, [id, userId]);
  return rows[0] ? rowToGoal(rows[0]) : null;
}

export async function createGoal(userId: number, g: GoalInput): Promise<Goal> {
  const rows = await q(
    `INSERT INTO goals (user_id, title, race_type, target_distance_m, target_time_s, target_date, notes, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [
      userId,
      g.title,
      g.raceType,
      g.targetDistanceM,
      g.targetTimeSec,
      g.targetDate,
      g.notes,
      g.status ?? "active",
    ]
  );
  return rowToGoal(rows[0]);
}

export async function updateGoal(
  userId: number,
  id: number,
  g: Partial<GoalInput>
): Promise<Goal | null> {
  const rows = await q(
    `UPDATE goals SET
       title = COALESCE($3, title),
       race_type = COALESCE($4, race_type),
       target_distance_m = $5,
       target_time_s = $6,
       target_date = $7,
       notes = $8,
       status = COALESCE($9, status),
       updated_at = now()
     WHERE id = $2 AND user_id = $1 RETURNING *`,
    [
      userId,
      id,
      g.title ?? null,
      g.raceType ?? null,
      g.targetDistanceM ?? null,
      g.targetTimeSec ?? null,
      g.targetDate ?? null,
      g.notes ?? null,
      g.status ?? null,
    ]
  );
  return rows[0] ? rowToGoal(rows[0]) : null;
}

export async function deleteGoal(userId: number, id: number): Promise<void> {
  await q(`DELETE FROM goals WHERE id = $1 AND user_id = $2`, [id, userId]);
}

// The coach's realistic race-day projection — set independently of the goal's
// target so updating other goal fields never wipes it.
export async function setGoalProjection(
  userId: number,
  id: number,
  projectedTimeSec: number | null
): Promise<Goal | null> {
  const rows = await q(
    `UPDATE goals SET projected_time_s = $3, updated_at = now()
     WHERE id = $2 AND user_id = $1 RETURNING *`,
    [userId, id, projectedTimeSec]
  );
  return rows[0] ? rowToGoal(rows[0]) : null;
}

// Record which uploaded run was this goal's race. Copies the run's finish time
// and date onto the goal (denormalized, so it survives run deletion) and marks
// the goal achieved. Returns null if the goal or run isn't the runner's.
export async function setGoalResult(
  userId: number,
  goalId: number,
  runId: number
): Promise<Goal | null> {
  const run = await getRun(userId, runId);
  if (!run) return null;
  const racedOn = run.startedAt.slice(0, 10);
  const rows = await q(
    `UPDATE goals
       SET result_run_id = $3, result_time_s = $4, raced_on = $5,
           status = 'achieved', updated_at = now()
     WHERE id = $2 AND user_id = $1 RETURNING *`,
    [userId, goalId, runId, run.durationSec, racedOn]
  );
  return rows[0] ? rowToGoal(rows[0]) : null;
}

// Re-copy a run's finish time onto any goal that recorded it as its race
// result (after the run is trimmed).
export async function syncGoalResultTime(userId: number, runId: number, timeSec: number) {
  await q(
    `UPDATE goals SET result_time_s = $3, updated_at = now()
     WHERE user_id = $1 AND result_run_id = $2`,
    [userId, runId, timeSec]
  );
}

// Undo a recorded race result and reactivate the goal.
export async function clearGoalResult(userId: number, goalId: number): Promise<Goal | null> {
  const rows = await q(
    `UPDATE goals
       SET result_run_id = NULL, result_time_s = NULL, raced_on = NULL,
           status = 'active', updated_at = now()
     WHERE id = $2 AND user_id = $1 RETURNING *`,
    [userId, goalId]
  );
  return rows[0] ? rowToGoal(rows[0]) : null;
}

// ---------- plans ----------

export async function getPlan(userId: number): Promise<Plan> {
  const rows = await q(`SELECT * FROM plans WHERE user_id = $1`, [userId]);
  if (!rows[0]) return { macro: null, weekly: null };
  return {
    macro: jsonField<MacroPlan>(rows[0].macro_json),
    weekly: jsonField<WeeklyPlan>(rows[0].weekly_json),
  };
}

async function upsertPlanField(
  userId: number,
  field: "macro_json" | "weekly_json",
  value: unknown
): Promise<void> {
  await q(
    `INSERT INTO plans (user_id, ${field}, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET ${field} = EXCLUDED.${field}, updated_at = now()`,
    [userId, JSON.stringify(value)]
  );
}

export async function setMacroPlan(userId: number, macro: MacroPlan): Promise<void> {
  await upsertPlanField(userId, "macro_json", macro);
}

// Update only the user's free-text plan instructions, preserving everything else.
// If no macro plan exists yet, create a minimal stub so the instructions still persist.
export async function setMacroInstructions(
  userId: number,
  instructions: string | null
): Promise<MacroPlan> {
  const { macro } = await getPlan(userId);
  const next: MacroPlan = macro
    ? { ...macro, instructions }
    : { summary: "", phases: [], instructions, updatedAt: new Date().toISOString() };
  await upsertPlanField(userId, "macro_json", next);
  return next;
}

export async function setWeeklyPlan(userId: number, weekly: WeeklyPlan): Promise<void> {
  await upsertPlanField(userId, "weekly_json", weekly);
}

// ---------- messages ----------

export async function listMessages(userId: number): Promise<ChatMessage[]> {
  const rows = await q(`SELECT * FROM messages WHERE user_id = $1 ORDER BY id ASC`, [userId]);
  return rows.map((r) => ({
    id: r.id as number,
    role: r.role as "user" | "assistant",
    content: r.content as string,
    createdAt: new Date(r.created_at as string).toISOString(),
  }));
}

export async function insertMessage(
  userId: number,
  role: "user" | "assistant",
  content: string
): Promise<ChatMessage> {
  const rows = await q(
    `INSERT INTO messages (user_id, role, content) VALUES ($1,$2,$3) RETURNING *`,
    [userId, role, content]
  );
  const r = rows[0];
  return {
    id: r.id as number,
    role,
    content,
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

export async function clearMessages(userId: number): Promise<void> {
  await q(`DELETE FROM messages WHERE user_id = $1`, [userId]);
}
