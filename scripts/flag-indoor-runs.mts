// Flag indoor runs imported before indoor detection existed: running rows with
// no GPS point whose series shows the Apple Watch indoor speed bug (samples
// faster than 1:10/km). No-GPS runs without the spike are usually outdoor runs
// that lost GPS or CSV imports, so they're left alone. Sets summary.indoor = true, and on summary.untrimmed too for
// trimmed runs, so PRs, best pace and the coach treat them as indoor.
//
//   Dry run:  NODE_OPTIONS=--no-warnings node --env-file=.env.local scripts/flag-indoor-runs.mts
//   Write:    NODE_OPTIONS=--no-warnings node --env-file=.env.local scripts/flag-indoor-runs.mts --write
//   Limit to some users:  --users=1,8
//
// --write first saves every row it will touch to indoor-flag-backup-<time>.json.
import fs from "node:fs";
import pg from "pg";

const write = process.argv.includes("--write");
const users = process.argv.find((a) => a.startsWith("--users="))?.slice(8).split(",").map(Number) ?? null;
const url = process.env.DATABASE_URL!;
const db = new pg.Client({
  connectionString: url,
  ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false },
});
await db.connect();

const { rows } = await db.query(`
  SELECT id, user_id, name, started_at, summary_json FROM runs
  WHERE sport = 'running'
    AND coalesce((summary_json->>'indoor')::boolean, false) = false
    AND jsonb_array_length(coalesce(summary_json->'series', '[]')) > 0
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(summary_json->'series') p
      WHERE p->>'lat' IS NOT NULL AND p->>'lng' IS NOT NULL)
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(summary_json->'series') p
      WHERE (p->>'paceSecPerKm')::float BETWEEN 1 AND 70)
    AND ($1::int[] IS NULL OR user_id = ANY($1))
  ORDER BY user_id, started_at`, [users]);

for (const r of rows)
  console.log(`user ${r.user_id}  #${r.id}  ${r.started_at.toISOString().slice(0, 10)}  ${r.name}`);
console.log(`${rows.length} run(s) to flag indoor${write ? "" : " (dry run; pass --write to save)"}`);

if (write && rows.length) {
  const backup = `indoor-flag-backup-${Date.now()}.json`;
  fs.writeFileSync(backup, JSON.stringify(rows));
  console.log(`backup: ${backup}`);
  await db.query(
    `UPDATE runs SET summary_json = CASE
       WHEN summary_json ? 'untrimmed'
         THEN jsonb_set(summary_json || '{"indoor": true}', '{untrimmed,indoor}', 'true')
       ELSE summary_json || '{"indoor": true}' END
     WHERE id = ANY($1)`,
    [rows.map((r) => r.id)]
  );
  console.log("done");
}
await db.end();
