"use client";

import { useFormStatus } from "react-dom";

// A form that posts to a server action, with an optional confirm() before it submits.
export function ActionForm({
  action,
  label,
  pendingLabel,
  confirmMessage,
  className,
}: {
  action: () => Promise<void>;
  label: string;
  pendingLabel?: string;
  confirmMessage?: string;
  className: string;
}) {
  return (
    <form
      action={action}
      onSubmit={
        confirmMessage
          ? (e) => {
              if (!window.confirm(confirmMessage)) e.preventDefault();
            }
          : undefined
      }
    >
      <SubmitButton label={label} pendingLabel={pendingLabel} className={className} />
    </form>
  );
}

function SubmitButton({
  label,
  pendingLabel,
  className,
}: {
  label: string;
  pendingLabel?: string;
  className: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={`${className} disabled:opacity-60`}>
      {pending && pendingLabel ? pendingLabel : label}
    </button>
  );
}
