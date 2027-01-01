"use server";

import { revalidatePath } from "next/cache";
import { deleteGroupExpense, deletePersonalExpense } from "@/lib/expenses";
import { requireUser } from "@/lib/session";
import { MAX_DRAFTS, placeDraft, readDraft, voiceContext, type Draft, type Outcome } from "@/lib/voice";

// The same expense again, now with the missing amount or group filled in.
export async function answerVoice(draft: Draft): Promise<Outcome> {
  const user = await requireUser();
  const outcome = await placeDraft(user.id, readDraft(draft), await voiceContext(user.id));
  if (outcome.kind === "saved") revalidatePath("/", "layout");
  return outcome;
}

export async function undoVoice(ids: string[]): Promise<void> {
  const user = await requireUser();
  for (const id of ids.slice(0, MAX_DRAFTS)) {
    if (!(await deletePersonalExpense(user.id, id))) await deleteGroupExpense(user.id, id);
  }
  revalidatePath("/", "layout");
}
