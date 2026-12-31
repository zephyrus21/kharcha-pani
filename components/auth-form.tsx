"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { loginAction, signupAction } from "@/app/actions/auth";

// One form for log in and sign up. `next` carries the post-login destination (a join page, or "/").
export function AuthForm({ mode, next }: { mode: "login" | "signup"; next: string }) {
  const signup = mode === "signup";
  const [state, formAction, pending] = useActionState(signup ? signupAction : loginAction, {});
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="glass rise flex w-full max-w-sm flex-col gap-6 rounded-[34px] p-5">
      <form
        action={formAction}
        onSubmit={(e) => {
          // Same pattern as expense-form: React resets uncontrolled fields after an action, so submit by hand.
          // The password field is remounted by key on each error, which clears it.
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => formAction(data));
        }}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="next" value={next} />
        {signup && (
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted">Name</span>
            <input
              name="name"
              autoComplete="name"
              required
              maxLength={60}
              className="field"
            />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted">Mobile number</span>
          <div className="flex items-center gap-2">
            <span className="flex min-h-11 items-center rounded-[18px] border border-line bg-chip px-3 text-base text-muted">
              +91
            </span>
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="username"
              required
              className="field min-w-0 flex-1"
            />
          </div>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted">Password</span>
          <div className="flex items-center gap-2">
            <input
              key={state.attempt ?? 0}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              required
              minLength={signup ? 8 : undefined}
              maxLength={128}
              className="field min-w-0 flex-1"
            />
            <button
              type="button"
              onClick={() => setShowPassword((on) => !on)}
              aria-pressed={showPassword}
              className="press min-h-11 rounded-[18px] px-3 text-sm font-semibold text-ink"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </label>
        {state.error && (
          <p key={state.attempt ?? 0} role="alert" className="nudge text-sm text-owe">
            {state.error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="btn disabled:opacity-60"
        >
          {pending ? (signup ? "Creating account…" : "Logging in…") : signup ? "Create account" : "Log in"}
        </button>
      </form>
      <p className="text-center text-sm text-muted">
        {signup ? "Already have an account? " : "New here? "}
        <Link
          href={`${signup ? "/login" : "/signup"}?next=${encodeURIComponent(next)}`}
          className="font-semibold text-ink"
        >
          {signup ? "Log in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}
