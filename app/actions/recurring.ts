"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { todayIST } from "@/lib/dates";
import { parseExpenseInput, parseGroupExpenseInput } from "@/lib/expense-input";
import { recurringEnabled } from "@/lib/flags";
import { parseSchedule } from "@/lib/recurring-input";
import { deleteRecurring, getRecurring, setRecurringPaused, updateRecurring } from "@/lib/recurring";
import { requireUser } from "@/lib/session";
import { choosable } from "@/lib/user-categories";

// Edits a repeating rule. Group rules take the group form; personal rules take the personal one.
export async function saveRecurring(
  id: string,
  _prev: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  if (!recurringEnabled()) return { error: "Repeating expenses are turned off." };
  const user = await requireUser();
  const stored = await getRecurring(user.id, id);
  if (!stored) return { error: "Repeating expense not found." };

  const schedule = parseSchedule(form);
  if (!schedule.ok) return { error: schedule.error };
  const categories = await choosable(user.id, stored.category);
  const input = stored.groupId ? parseGroupExpenseInput(form, categories) : parseExpenseInput(form, categories);
  if (!input.ok) return { error: input.error };

  const result = await updateRecurring(user.id, id, input.value, schedule.value, todayIST());
  if (!result.ok) return { error: result.error };

  revalidatePath("/");
  revalidatePath("/recurring");
  redirect(stored.groupId ? `/recurring?group=${stored.groupId}` : "/recurring");
}

export async function setRecurringPausedAction(id: string, paused: boolean): Promise<void> {
  if (!recurringEnabled()) notFound();
  const user = await requireUser();
  const stored = await getRecurring(user.id, id);
  if (typeof paused === "boolean") await setRecurringPaused(user.id, id, paused, todayIST());

  revalidatePath("/");
  revalidatePath("/recurring");
  redirect(stored?.groupId ? `/recurring?group=${stored.groupId}` : "/recurring");
}

export async function removeRecurring(id: string): Promise<void> {
  if (!recurringEnabled()) notFound();
  const user = await requireUser();
  const stored = await getRecurring(user.id, id);
  await deleteRecurring(user.id, id);

  revalidatePath("/recurring");
  redirect(stored?.groupId ? `/recurring?group=${stored.groupId}` : "/recurring");
}
