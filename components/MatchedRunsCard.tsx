import Link from "next/link";
import type { RunRow } from "@/lib/types";
import { formatDate, formatDuration, formatPace } from "@/lib/parseRun";
import { Card, interactiveRow } from "@/components/ui";
import { MatchedRunsChart } from "@/components/Charts";

// Strava-style "Matched Runs": every run like this one (see matchedRuns), its
// pace over time, and how each compares to the group's average.
export function MatchedRunsCard({
  runId,
  matches,
  effortById,
}: {
  runId: number;
  matches: RunRow[];
  effortById: Map<number, number>;
}) {
  const avg = matches.reduce((a, r) => a + r.avgPaceSecPerKm, 0) / matches.length;
  const paces = matches.map((r) => r.avgPaceSecPerKm);
  // This run on top as the baseline; the others newest first, each vs it.
  const self = matches.find((r) => r.id === runId)!;
  const rows = [self, ...matches.filter((r) => r.id !== runId).reverse()];
  return (
    <Card className="p-5 mb-2 md:mb-6">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-1">
        <h2 className="font-medium">Matched runs</h2>
        <span className="text-xs text-muted tabular-nums">
          {matches.length - 1} matched · fastest <strong className="text-foreground">{formatPace(Math.min(...paces))}</strong>
          {" · "}avg <strong className="text-foreground">{formatPace(avg)}</strong>
          {" · "}slowest <strong className="text-foreground">{formatPace(Math.max(...paces))}</strong>
        </span>
      </div>
      <p className="text-xs text-muted mb-3">Runs of similar distance, average and max heart rate (±4 bpm) from the same start.</p>
      <MatchedRunsChart
        avg={avg}
        points={matches.map((r) => ({ id: r.id, date: r.startedAt.slice(0, 10), pace: r.avgPaceSecPerKm, current: r.id === runId }))}
      />
      <table className="w-full text-sm mt-4 tabular-nums">
        <thead className="text-xs text-muted text-left whitespace-nowrap">
          <tr>
            <th className="font-normal py-1 pr-3">Date</th>
            <th className="font-normal">Run</th>
            <th className="font-normal text-right pl-3">Pace</th>
            <th className="font-normal text-right pl-3">vs this run</th>
            <th className="font-normal text-right pl-3">Avg HR</th>
            <th className="font-normal text-right pl-3 max-md:hidden">Max HR</th>
            <th className="font-normal text-right pl-3 max-md:hidden">Time</th>
            <th className="font-normal text-right pl-3 max-md:hidden">Effort</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const d = Math.round(r.avgPaceSecPerKm - self.avgPaceSecPerKm);
            return (
              <tr key={r.id} className={`border-t border-border ${r.id === runId ? "bg-black/4 font-medium" : interactiveRow}`}>
                <td className="py-2 pr-3 text-muted whitespace-nowrap">{formatDate(r.startedAt)}</td>
                <td className="truncate max-w-0 w-full pr-2">
                  {r.id === runId ? (
                    <>
                      {r.name}
                      <span className="ml-2 align-[1px] text-[10px] font-medium px-1.5 py-px rounded-full border border-accent/40 bg-accent/10 text-accent whitespace-nowrap">
                        this run
                      </span>
                    </>
                  ) : (
                    <Link href={`/runs/${r.id}`} className="hover:underline">{r.name}</Link>
                  )}
                </td>
                <td className="text-right whitespace-nowrap pl-3">{formatPace(r.avgPaceSecPerKm)}</td>
                <td className={`text-right whitespace-nowrap pl-3 ${r.id === runId ? "text-muted" : d < 0 ? "text-emerald-600" : d > 0 ? "text-rose-600" : "text-muted"}`}>
                  {r.id === runId ? "—" : paceDelta(d)}
                </td>
                <td className="text-right whitespace-nowrap pl-3">{r.avgHr ? Math.round(r.avgHr) : "—"}</td>
                <td className="text-right whitespace-nowrap pl-3 max-md:hidden">{r.maxHr ? Math.round(r.maxHr) : "—"}</td>
                <td className="text-right whitespace-nowrap pl-3 max-md:hidden">{formatDuration(r.durationSec)}</td>
                <td className="text-right pl-3 max-md:hidden">{effortById.get(r.id) ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

// "+8s/km" under a minute, "+1:01/km" from a minute up.
function paceDelta(d: number): string {
  const sign = d > 0 ? "+" : d < 0 ? "−" : "±";
  const a = Math.abs(d);
  return a < 60 ? `${sign}${a}s/km` : `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}/km`;
}
