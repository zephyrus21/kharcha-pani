"use server";

import { revalidatePath } from "next/cache";
import { todayIST } from "@/lib/dates";
import { addIncome, parseIncomeInput, removeIncome, stopIncome } from "@/lib/income";
import { requireUser } from "@/lib/session";

type State = { error?: string; done?: string };

export async function addIncomeAction(_prev: State, form: FormData): Promise<State> {
  const user = await requireUser();
  const parsed = parseIncomeInput(form);
  if (!parsed.ok) return { error: parsed.error };
  await addIncome(user.id, parsed.value);
  revalidatePath("/insights", "layout");
  return { done: `${parsed.value.name} added.` };
}

// This month is the last one that counts.
export async function stopIncomeAction(id: string): Promise<void> {
  const user = await requireUser();
  await stopIncome(user.id, id, todayIST().slice(0, 7));
  revalidatePath("/insights", "layout");
}

export async function removeIncomeAction(id: string): Promise<void> {
  const user = await requireUser();
  await removeIncome(user.id, id);
  revalidatePath("/insights", "layout");
}
