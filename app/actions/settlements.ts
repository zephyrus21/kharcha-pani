"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseSettlementInput } from "@/lib/settlement-input";
import { createSettlement, deleteSettlement } from "@/lib/settlements";
import { requireUser } from "@/lib/session";

export async function recordSettlement(
  groupId: string,
  _prev: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = parseSettlementInput(form);
  if (!parsed.ok) return { error: parsed.error };

  if (!(await createSettlement(user.id, groupId, parsed.value)))
    return { error: "Choose people from this group." };

  revalidatePath("/");
  revalidatePath("/groups");
  revalidatePath(`/groups/${groupId}`);
  redirect(`/groups/${groupId}`);
}

export async function removeSettlement(id: string): Promise<void> {
  const user = await requireUser();
  const groupId = await deleteSettlement(user.id, id);
  revalidatePath("/");
  revalidatePath("/groups");
  if (!groupId) redirect("/groups");

  revalidatePath(`/groups/${groupId}`);
  redirect(`/groups/${groupId}`);
}
