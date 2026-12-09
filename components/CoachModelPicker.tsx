"use client";

import { COACH_MODELS } from "@/lib/coachDefs";
import { HeaderSelect } from "@/components/HeaderSelect";

// Compact model switcher for the Coach page header (names only; full
// descriptions live in Settings). Claude models only appear when
// the runner has saved their own Anthropic API key (they're paid).
export function CoachModelPicker({
  initialModel,
  hasAnthropicKey,
  demo,
  onDemoChange,
}: {
  initialModel: string;
  hasAnthropicKey: boolean;
  demo?: boolean;
  onDemoChange?: (model: string) => void;
}) {
  // Hide Claude (paid) models unless a key is set — and always from the demo,
  // which would otherwise spend the owner's Anthropic credits.
  const options = COACH_MODELS.filter(
    (m) => m.provider !== "anthropic" || (hasAnthropicKey && !demo)
  );
  // If the saved model isn't selectable (e.g. a Claude model after the key was
  // removed), fall back to the first available option for display.
  const initial = options.some((m) => m.id === initialModel)
    ? initialModel
    : options[0]?.id ?? initialModel;

  return (
    <HeaderSelect
      label="Model"
      initial={initial}
      options={options}
      endpoint="/api/coach-model"
      field="model"
      ariaLabel="Coach model"
      demo={demo}
      onDemoChange={onDemoChange}
    />
  );
}
