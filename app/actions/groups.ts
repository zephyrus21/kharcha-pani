"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { joinGroup, createGroup, setInvite } from "@/lib/groups";
import { parseGroupName } from "@/lib/invite";
import { requireUser } from "@/lib/session";

export async function createGroupAction(
  _prev: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = parseGroupName(form.get("name"));
  if (!parsed.ok) return { error: parsed.error };

  const id = await createGroup(user.id, parsed.value);
  revalidatePath("/groups");
  redirect(`/groups/${id}`);
}

export async function setInviteAction(
  groupId: string,
  action: "regenerate" | "revoke",
): Promise<void> {
  const user = await requireUser();
  await setInvite(user.id, groupId, action);
  revalidatePath(`/groups/${groupId}/settings`);
}

export async function joinGroupAction(token: string): Promise<void> {
  const user = await requireUser(`/join/${token}`);
  const groupId = await joinGroup(user.id, token);
  if (!groupId) redirect(`/join/${encodeURIComponent(token)}`);
  revalidatePath("/groups");
  redirect(`/groups/${groupId}`);
}
