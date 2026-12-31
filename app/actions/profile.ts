"use server";

import { revalidatePath } from "next/cache";
import { setMonthlyBudget, setOwnUpiId } from "@/lib/accounts";
import { requireUser } from "@/lib/session";

export async function saveUpiId(
  _prev: { error?: string; done?: string },
  form: FormData,
): Promise<{ error?: string; done?: string }> {
  const user = await requireUser();
  const value = form.get("upiId");
  const text = typeof value === "string" ? value : "";
  if (!(await setOwnUpiId(user.id, text))) return { error: "Enter a valid UPI ID, like name@bank." };
  revalidatePath("/profile");
  return { done: text.trim() === "" ? "UPI ID removed." : "UPI ID saved." };
}

export async function saveBudget(
  _prev: { error?: string; done?: string },
  form: FormData,
): Promise<{ error?: string; done?: string }> {
  const user = await requireUser();
  const value = form.get("budget");
  const text = typeof value === "string" ? value : "";
  if (!(await setMonthlyBudget(user.id, text))) return { error: "Enter a valid amount, like 32000." };
  revalidatePath("/");
  return { done: text.trim() === "" ? "Budget removed." : "Budget saved." };
}
