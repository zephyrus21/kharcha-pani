"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { todayIST } from "@/lib/dates";
import { parseExpenseInput, parseGroupExpenseInput } from "@/lib/expense-input";
import {
  createGroupExpense,
  createPersonalExpense,
  deleteGroupExpense,
  deletePersonalExpense,
  getGroupExpense,
  getPersonalExpense,
  updateGroupExpense,
  updatePersonalExpense,
} from "@/lib/expenses";
import { recurringEnabled } from "@/lib/flags";
import { parseSchedule } from "@/lib/recurring-input";
import { createRecurring } from "@/lib/recurring";
import { requireUser } from "@/lib/session";
import { choosable } from "@/lib/user-categories";

export async function saveExpense(
  id: string | null,
  _prev: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const user = await requireUser();

  // A new expense is a group expense when a group is submitted. An existing one keeps the group it has.
  const submitted = form.get("groupId");
  const submittedGroupId = typeof submitted === "string" ? submitted.trim() : "";
  const stored = id === null ? null : await getGroupExpense(user.id, id);
  const groupId = id === null ? submittedGroupId || null : (stored?.groupId ?? null);

  const personal = id === null || stored ? null : await getPersonalExpense(user.id, id);
  const categories = await choosable(user.id, stored?.category ?? personal?.category);

  // A new expense with Repeat set becomes a rule; the entry for today (or any missed date) is created right away.
  const repeat = form.get("repeat");
  if (id === null && typeof repeat === "string" && repeat.trim() !== "") {
    if (!recurringEnabled()) return { error: "Repeating expenses are turned off." };
    const schedule = parseSchedule(form);
    if (!schedule.ok) return { error: schedule.error };
    const input = groupId ? parseGroupExpenseInput(form, categories) : parseExpenseInput(form, categories);
    if (!input.ok) return { error: input.error };

    const created = await createRecurring(user.id, groupId, input.value, schedule.value, todayIST());
    if (!created.ok) return { error: created.error };
    revalidatePath("/");
    revalidatePath("/recurring");
    if (groupId) revalidatePath(`/groups/${groupId}`);
    redirect(groupId ? `/recurring?group=${groupId}` : "/recurring");
  }

  if (groupId) {
    const parsed = parseGroupExpenseInput(form, categories);
    if (!parsed.ok) return { error: parsed.error };

    if (id === null) {
      if (!(await createGroupExpense(user.id, groupId, parsed.value)))
        return { error: "Choose people from this group." };
    } else if (!(await updateGroupExpense(user.id, id, parsed.value))) {
      return { error: "Expense not found." };
    }

    revalidatePath("/");
    revalidatePath("/groups");
    revalidatePath(`/groups/${groupId}`);
    redirect(`/groups/${groupId}`);
  }

  const parsed = parseExpenseInput(form, categories);
  if (!parsed.ok) return { error: parsed.error };

  if (id === null) {
    await createPersonalExpense(user.id, parsed.value);
  } else if (!(await updatePersonalExpense(user.id, id, parsed.value))) {
    return { error: "Expense not found." };
  }

  revalidatePath("/");
  redirect(id === null ? "/" : `/expenses?month=${parsed.value.spentOn.slice(0, 7)}`);
}

// Copies one of the user's own personal expenses to today. Returns the new ID, or null if it is gone.
export async function addAgain(id: string): Promise<string | null> {
  const user = await requireUser();
  const source = await getPersonalExpense(user.id, id);
  if (!source || !(await choosable(user.id)).includes(source.category)) return null;
  const { amountPaise, category, description } = source;
  const added = await createPersonalExpense(user.id, { amountPaise, category, description, spentOn: todayIST() });
  revalidatePath("/");
  return added;
}

export async function undoAddAgain(id: string): Promise<void> {
  const user = await requireUser();
  await deletePersonalExpense(user.id, id);
  revalidatePath("/");
}

export async function removeExpense(id: string): Promise<void> {
  const user = await requireUser();
  const stored = await getGroupExpense(user.id, id);
  if (stored?.groupId) {
    await deleteGroupExpense(user.id, id);
    revalidatePath("/");
    revalidatePath("/groups");
    revalidatePath(`/groups/${stored.groupId}`);
    redirect(`/groups/${stored.groupId}`);
  }

  const personal = await getPersonalExpense(user.id, id);
  await deletePersonalExpense(user.id, id);
  revalidatePath("/");
  redirect(personal ? `/expenses?month=${personal.spentOn.slice(0, 7)}` : "/expenses");
}
