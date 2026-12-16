// Self-check: picking HealthFit's newest "Health Metrics_vN" sheet.
//   NODE_OPTIONS=--no-warnings node --env-file=.env.local bench/health-sheet-version-check.mts [sheetId]
// With a sheetId (and Google creds) it also runs the live Drive lookup.
import assert from "node:assert";
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(spec, ctx, next) {
        try { return await next(spec, ctx); }
        catch (e) {
          if (spec.startsWith(".")) return await next(spec + ".ts", ctx);
          throw e;
        }
      }
    `),
  import.meta.url
);

const { sheetVersion, findNewerSheet } = await import("../lib/healthSheet.ts");

assert.deepStrictEqual(sheetVersion("Health Metrics_v7"), { base: "Health Metrics", v: 7 });
assert.deepStrictEqual(sheetVersion("Health Metrics_v12"), { base: "Health Metrics", v: 12 });
assert.deepStrictEqual(sheetVersion("Health Metrics v3"), { base: "Health Metrics", v: 3 });
assert.deepStrictEqual(sheetVersion("Health Metrics"), { base: "Health Metrics", v: 0 });
// v12 must beat v9 numerically, not as text.
assert.ok(sheetVersion("Health Metrics_v12").v > sheetVersion("Health Metrics_v9").v);
console.log("sheetVersion ok");

const id = process.argv[2];
if (id) console.log("newer than", id, "→", await findNewerSheet(id));
