"use client";

import { startTransition, useActionState, useState } from "react";
import { changePasswordAction } from "@/app/actions/auth";

export function PasswordForm({ phone }: { phone: string }) {
  const [state, formAction, pending] = useActionState(changePasswordAction, {});
  const [show, setShow] = useState(false);

  return (
    <form
      onSubmit={(e) => {
        // Keeps what was typed after an error.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="glass rise flex flex-col gap-4 rounded-[34px] p-5"
    >
      {/* Tells a password manager which login to update. */}
      <input type="text" autoComplete="username" value={phone} readOnly hidden />
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">Current password</span>
        <input
          name="current"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          required
          maxLength={128}
          className="field"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">New password, at least 8 characters</span>
        <input
          name="password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          className="field"
        />
      </label>
      <button
        type="button"
        onClick={() => setShow((on) => !on)}
        aria-pressed={show}
        className="press min-h-11 self-start px-1 text-sm font-semibold"
      >
        {show ? "Hide passwords" : "Show passwords"}
      </button>
      {state.error && (
        <p key={state.attempt} role="alert" className="nudge text-sm font-medium text-owe">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn disabled:opacity-60">
        {pending ? "Changing…" : "Change password"}
      </button>
      <p className="text-sm text-muted">Your other devices will be signed out.</p>
    </form>
  );
}
