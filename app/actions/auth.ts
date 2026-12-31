"use server";

import { redirect } from "next/navigation";
import { CredentialsSignin } from "next-auth";
import { signIn } from "@/auth";
import { createAccount } from "@/lib/accounts";
import { safeNext } from "@/lib/invite";

const WRONG = "Wrong phone number or password.";

type AuthState = { error?: string; attempt?: number };

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}

// Auth.js throws CredentialsSignin for a bad phone or password. Anything else, including redirect(), is rethrown.
async function signInWithPassword(phone: string, password: string): Promise<AuthState | null> {
  try {
    await signIn("credentials", { phone, password, redirect: false });
    return null;
  } catch (error) {
    if (error instanceof CredentialsSignin) return { error: WRONG };
    throw error;
  }
}

export async function loginAction(prev: AuthState, form: FormData): Promise<AuthState> {
  const failed = await signInWithPassword(text(form.get("phone")), text(form.get("password")));
  if (failed) return { ...failed, attempt: (prev.attempt ?? 0) + 1 };
  redirect(safeNext(form.get("next")));
}

export async function signupAction(prev: AuthState, form: FormData): Promise<AuthState> {
  const phone = text(form.get("phone"));
  const password = text(form.get("password"));
  const created = await createAccount({ name: form.get("name"), phone, password });
  if (!created.ok) return { error: created.error, attempt: (prev.attempt ?? 0) + 1 };
  // The number is not verified (no SMS). Signing up logs the person in straight away.
  const failed = await signInWithPassword(phone, password);
  if (failed) return { ...failed, attempt: (prev.attempt ?? 0) + 1 };
  redirect(safeNext(form.get("next")));
}
