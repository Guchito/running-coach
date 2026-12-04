// Reset the Playwright test account (TEST_USER_EMAIL) to a known state: wipe
// all its data, then copy a small slice from the demo account (DEMO_USER_EMAIL).
// Skips secrets/integrations, chat history and home location; GPS is shifted.
//
//   NODE_OPTIONS=--no-warnings node --env-file=.env.local scripts/reset-test-account.mts
import pg from "pg";

const RUNS = 15;
const GYM = 5;
const GOALS = 2;
const HEALTH_DAYS = 28;
// ponytail: fixed offset hides where routes are, not their shape. Drop lat/lng if that matters.
const GPS_SHIFT = { lat: 0.37, lng: -0.52 };

const testEmail = process.env.TEST_USER_EMAIL?.trim().toLowerCase();
const demoEmail = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
if (!testEmail || !demoEmail) throw new Error("Set TEST_USER_EMAIL and DEMO_USER_EMAIL in .env.local");
if (testEmail === demoEmail) throw new Error("TEST_USER_EMAIL must not be the demo account");

const url = process.env.DATABASE_URL!;
const db = new pg.Client({
  connectionString: url,
  ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false },
});

type Point = { lat?: number; lng?: number };
type Summary = { series?: Point[]; untrimmed?: Summary };
function shiftGps(s: Summary): Summary {
  return {
    ...s,
    series: s.series?.map((p) =>
      p.lat == null || p.lng == null ? p : { ...p, lat: p.lat + GPS_SHIFT.lat, lng: p.lng + GPS_SHIFT.lng }
    ),
    untrimmed: s.untrimmed && shiftGps(s.untrimmed),
  };
}

async function userId(email: string): Promise<number> {
  const { rows } = await db.query("SELECT id FROM users WHERE email = $1", [email]);
  if (!rows[0]) throw new Error(`No user with email ${email}`);
  return rows[0].id;
}

await db.connect();
try {
  const demo = await userId(demoEmail);
  const test = await userId(testEmail);
  await db.query("BEGIN");

  for (const t of ["runs", "goals", "plans", "messages", "gym_sessions", "health_metrics", "lthr_tests"]) {
    await db.query(`DELETE FROM ${t} WHERE user_id = $1`, [test]);
  }

  // HR settings, so zones render. No keys, tokens, Drive/Sheet IDs or home.
  await db.query(
    `UPDATE users t SET max_hr = d.max_hr, lactate_threshold_hr = d.lactate_threshold_hr,
       hr_zones = d.hr_zones, lthr_test_interval_weeks = d.lthr_test_interval_weeks
     FROM users d WHERE t.id = $1 AND d.id = $2`,
    [test, demo]
  );

  // Latest runs, plus the latest indoor run in case none is among them.
  const { rows: runs } = await db.query(
    `SELECT * FROM runs WHERE id IN (
       (SELECT id FROM runs WHERE user_id = $1 ORDER BY started_at DESC LIMIT $2)
       UNION
       (SELECT id FROM runs WHERE user_id = $1 AND summary_json->>'indoor' = 'true'
        ORDER BY started_at DESC LIMIT 1))`,
    [demo, RUNS]
  );
  const runIdMap = new Map<number, number>();
  for (const r of runs) {
    const { rows } = await db.query(
      `INSERT INTO runs (user_id, name, started_at, distance_m, duration_s, avg_pace_s, avg_hr, max_hr,
         avg_cadence, avg_power, elev_gain_m, summary_json, sport)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [test, r.name, r.started_at, r.distance_m, r.duration_s, r.avg_pace_s, r.avg_hr, r.max_hr,
       r.avg_cadence, r.avg_power, r.elev_gain_m, shiftGps(r.summary_json), r.sport]
    );
    runIdMap.set(r.id, rows[0].id);
  }

  const { rows: goals } = await db.query(
    "SELECT * FROM goals WHERE user_id = $1 ORDER BY (status = 'active') DESC, updated_at DESC LIMIT $2",
    [demo, GOALS]
  );
  for (const g of goals) {
    await db.query(
      `INSERT INTO goals (user_id, title, race_type, target_distance_m, target_time_s, target_date, notes,
         status, projected_time_s, result_run_id, result_time_s, raced_on)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [test, g.title, g.race_type, g.target_distance_m, g.target_time_s, g.target_date, g.notes,
       g.status, g.projected_time_s, runIdMap.get(g.result_run_id) ?? null, g.result_time_s, g.raced_on]
    );
  }

  await db.query(
    `INSERT INTO plans (user_id, macro_json, weekly_json)
     SELECT $1, macro_json, weekly_json FROM plans WHERE user_id = $2`,
    [test, demo]
  );

  await db.query(
    `INSERT INTO gym_sessions (user_id, name, type, started_at, duration_s, rpe, avg_hr, max_hr, calories,
       notes, summary_json, exercises_json, strong_link)
     SELECT $1, name, type, started_at, duration_s, rpe, avg_hr, max_hr, calories,
       notes, summary_json, exercises_json, strong_link
     FROM gym_sessions WHERE user_id = $2 ORDER BY started_at DESC LIMIT $3`,
    [test, demo, GYM]
  );

  await db.query(
    `INSERT INTO health_metrics (user_id, date, active_kcal, resting_kcal, resting_hr, hrv, steps, vo2_max,
       exercise_min, stand_hours, sleep_min, in_bed_min, sleep_core_min, sleep_deep_min, sleep_rem_min,
       sleep_awake_min, weight_kg, body_fat_pct, notes)
     SELECT $1, date, active_kcal, resting_kcal, resting_hr, hrv, steps, vo2_max,
       exercise_min, stand_hours, sleep_min, in_bed_min, sleep_core_min, sleep_deep_min, sleep_rem_min,
       sleep_awake_min, weight_kg, body_fat_pct, notes
     FROM health_metrics WHERE user_id = $2
       AND date > (SELECT max(date) FROM health_metrics WHERE user_id = $2) - $3::int`,
    [test, demo, HEALTH_DAYS]
  );

  await db.query(
    `INSERT INTO lthr_tests (user_id, tested_on, lthr, max_hr, notes)
     SELECT $1, tested_on, lthr, max_hr, notes FROM lthr_tests WHERE user_id = $2`,
    [test, demo]
  );

  await db.query("COMMIT");
  console.log(`Reset ${testEmail}: ${runs.length} runs, ${goals.length} goals copied from demo.`);
} catch (e) {
  await db.query("ROLLBACK").catch(() => {});
  throw e;
} finally {
  await db.end();
}
