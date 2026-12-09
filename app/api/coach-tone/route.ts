import { NextRequest, NextResponse } from "next/server";
import { setCoachTone } from "@/lib/db";
import { getCurrentUserId, unauthorized } from "@/lib/auth";
import { COACH_TONES } from "@/lib/coachDefs";

export const runtime = "nodejs";

// Set how harsh the coach is (supportive / strict / drill sergeant).
export async function PUT(req: NextRequest) {
  const userId = await getCurrentUserId();
  if (!userId) return unauthorized();
  const body = (await req.json().catch(() => null)) as { tone?: unknown } | null;
  if (!COACH_TONES.some((t) => t.id === body?.tone)) {
    return NextResponse.json({ error: "Unknown tone." }, { status: 400 });
  }
  const user = await setCoachTone(userId, body!.tone as string);
  return NextResponse.json({ tone: user.coachTone });
}
