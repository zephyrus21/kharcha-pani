"use client";

import { useActionState } from "react";
import { addCommentAction } from "@/app/actions/groups";

export function CommentForm({ expenseId, maxLength }: { expenseId: string; maxLength: number }) {
  const [state, formAction, pending] = useActionState(addCommentAction.bind(null, expenseId), {});
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <div className="flex gap-2">
        {/* React empties the form after each try, so a comment that was refused is put back. */}
        <input
          name="text"
          required
          maxLength={maxLength}
          autoComplete="off"
          aria-label="Add a comment"
          placeholder="Add a comment"
          defaultValue={state.text}
          className="field min-w-0 flex-1"
        />
        <button type="submit" disabled={pending} className="btn btn-small shrink-0 px-5! disabled:opacity-60">
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
      {state.error && (
        <p role="alert" className="text-sm font-medium text-owe">
          {state.error}
        </p>
      )}
    </form>
  );
}
