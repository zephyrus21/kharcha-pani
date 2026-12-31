"use server";

import { revalidatePath } from "next/cache";
import { parseCategoryInput } from "@/lib/categories";
import { requireUser } from "@/lib/session";
import { removeCategory, saveCategory } from "@/lib/user-categories";

export async function saveCategoryAction(id: string | null, form: FormData): Promise<{ error?: string }> {
  const user = await requireUser();
  const input = parseCategoryInput(form);
  if (!input.ok) return { error: input.error };
  const saved = await saveCategory(user.id, id, input.value);
  if (!saved.ok) return { error: saved.error };
  // Names and emoji appear on nearly every screen.
  revalidatePath("/", "layout");
  return {};
}

export async function removeCategoryAction(id: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!(await removeCategory(user.id, id))) return { error: "This category can't be removed." };
  revalidatePath("/", "layout");
  return {};
}
