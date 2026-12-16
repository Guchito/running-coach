import Link from "next/link";
import { listHealthMetrics, latestSyncedHealthDate } from "@/lib/db";
import { HealthStaleNotice } from "@/components/HealthStaleNotice";
import { PageShell, Card, EmptyState, Button } from "@/components/ui";
import { HealthCard } from "@/components/HealthCard";
import { HealthCharts } from "@/components/HealthCharts";
import { requireUserId } from "@/lib/auth";
import { formatDate } from "@/lib/parseRun";
import type { HealthMetric } from "@/lib/types";

export const dynamic = "force-dynamic";

// Everything the HealthFit sheet syncs (plus manual logs), with progression.
// Reached from the dashboard's Health card.
export default async function HealthPage() {
  const userId = await requireUserId();
  const [metrics, latestSynced] = await Promise.all([
    listHealthMetrics(userId, 1000),
    latestSyncedHealthDate(userId),
  ]);

  if (!metrics.length) {
    return (
      <PageShell title="Health" subtitle="Daily recovery, sleep, and body data.">
        <EmptyState
          title="No health data yet"
          body="Link your HealthFit “Health Metrics” Google Sheet in Settings and sync — resting HR, HRV, sleep, weight and more land here daily. You can also log resting HR and weight by hand on your Profile."
          action={<Button href="/settings">Open Settings</Button>}
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      title="Health"
      subtitle="Daily recovery, sleep, and body data — synced from Apple Health."
      action={
        <Link href="/profile" className="tap text-sm text-accent shrink-0">
          Log a value →
        </Link>
      }
    >
      <div className="mb-2 md:mb-4">
        <HealthStaleNotice latest={latestSynced} />
      </div>
      <div className="mb-2 md:mb-6">
        <HealthCard metrics={metrics} title="Latest" />
      </div>

      <HealthCharts metrics={metrics} />

      <RecentDaysTable metrics={metrics.slice(0, 14)} />
    </PageShell>
  );
}

const fmtSleep = (min: number) =>
  `${Math.floor(min / 60)}h${String(Math.round(min) % 60).padStart(2, "0")}`;

function RecentDaysTable({ metrics }: { metrics: HealthMetric[] }) {
  const dash = <span className="text-muted/50">—</span>;
  // Columns nobody syncs (no scale, no notes) are just a wall of dashes.
  const hasWeight = metrics.some((m) => m.weightKg != null);
  const hasNotes = metrics.some((m) => m.notes);
  return (
    <Card className="p-5 mt-2 md:mt-4">
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 className="font-medium">Last 14 days</h2>
        <span className="md:hidden text-xs text-muted">swipe for more →</span>
      </div>
      <div className="overflow-x-auto -mx-5 px-5">
        <table className="w-full text-sm whitespace-nowrap">
          <thead>
            <tr className="text-xs uppercase tracking-wide text-muted text-left">
              <th className="font-medium py-2 pr-4">Date</th>
              <th className="font-medium py-2 pr-4 text-right">RHR</th>
              <th className="font-medium py-2 pr-4 text-right">HRV</th>
              <th className="font-medium py-2 pr-4 text-right">Sleep</th>
              <th className="font-medium py-2 pr-4 text-right">Steps</th>
              <th className="font-medium py-2 pr-4 text-right">Active</th>
              {hasWeight && <th className="font-medium py-2 pr-4 text-right">Weight</th>}
              {hasNotes && <th className="font-medium py-2">Note</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {metrics.map((m) => (
              <tr key={m.date}>
                <td className="py-2 pr-4 text-muted">{formatDate(m.date)}</td>
                <td className="py-2 pr-4 text-right">{m.restingHr != null ? `${m.restingHr}` : dash}</td>
                <td className="py-2 pr-4 text-right">{m.hrv != null ? `${m.hrv}` : dash}</td>
                <td className="py-2 pr-4 text-right">{m.sleepMin != null ? fmtSleep(m.sleepMin) : dash}</td>
                <td className="py-2 pr-4 text-right">{m.steps != null ? m.steps.toLocaleString("en-GB") : dash}</td>
                <td className="py-2 pr-4 text-right">{m.activeKcal != null ? `${m.activeKcal} kcal` : dash}</td>
                {hasWeight && <td className="py-2 pr-4 text-right">{m.weightKg != null ? `${m.weightKg.toFixed(1)} kg` : dash}</td>}
                {hasNotes && <td className="py-2 text-xs text-muted max-w-48 truncate">{m.notes ?? ""}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
