import Link from "next/link";
import { formatDate } from "@/lib/parseRun";

const STALE_DAYS = 3; // today's row is partial and HealthFit exports lag a day

// Warns when the HealthFit sheet stopped delivering — usually HealthFit rolled
// over to a new "Health Metrics_vN" file that isn't shared with the app yet.
export function HealthStaleNotice({ latest, linkSettings = true }: { latest: string | null; linkSettings?: boolean }) {
  if (!latest) return null;
  const days = Math.floor((Date.now() - Date.parse(`${latest}T00:00:00Z`)) / 86400000);
  if (days <= STALE_DAYS) return null;
  return (
    <div role="status" className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm">
      <span className="font-medium text-warn">
        Health data last updated {formatDate(latest)} ({days} days ago).
      </span>{" "}
      HealthFit may have started a new &ldquo;Health Metrics&rdquo; sheet. Share it with
      the service account (or move it into the shared folder), then sync.
      {linkSettings && (
        <>
          {" "}
          <Link href="/settings" className="text-accent underline underline-offset-2">
            Open Settings
          </Link>
        </>
      )}
    </div>
  );
}
