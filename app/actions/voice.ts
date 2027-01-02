"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { MAX_DRAFTS, placeDraft, readDraft, undoOne, voiceContext, type Draft, type Outcome, type Undo } from "@/lib/voice";

// The same thing again, now with the missing amount, group or expense filled in.
export async function answerVoice(draft: Draft): Promise<Outcome> {
  const user = await requireUser();
  const outcome = await placeDraft(user.id, readDraft(draft), await voiceContext(user.id));
  if (outcome.kind === "saved") revalidatePath("/", "layout");
  return outcome;
}

export async function undoVoice(steps: Undo[]): Promise<void> {
  const user = await requireUser();
  // Newest first, so two changes to one expense go back to where it began.
  for (const step of steps.slice(0, MAX_DRAFTS).reverse()) await undoOne(user.id, step);
  revalidatePath("/", "layout");
}
