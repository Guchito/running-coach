"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui";
import { COACH_TONES } from "@/lib/coachDefs";

// Pick the coach's personality. Saves on click, reverts if the save fails.
export function CoachToneForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [tone, setTone] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  async function pick(next: string) {
    const prev = tone;
    setTone(next); // optimistic
    setError(null);
    const res = await fetch("/api/coach-tone", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tone: next }),
    }).catch(() => null);
    if (!res?.ok) {
      setTone(prev);
      setError("Failed to save");
      return;
    }
    router.refresh();
  }

  return (
    <Card className="p-6">
      <div className="space-y-3">
        {COACH_TONES.map((t) => (
          <label
            key={t.id}
            className={`flex gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${
              tone === t.id ? "border-accent bg-accent-soft" : "border-border hover:bg-black/4"
            }`}
          >
            <input
              type="radio"
              name="coach-tone"
              value={t.id}
              checked={tone === t.id}
              onChange={() => pick(t.id)}
              className="mt-1 accent-accent"
            />
            <div>
              <div className="font-medium">{t.label}</div>
              <div className="text-sm text-muted">{t.blurb}</div>
            </div>
          </label>
        ))}
      </div>
      {error && <p className="text-sm text-red-600 mt-3">{error}</p>}
    </Card>
  );
}
