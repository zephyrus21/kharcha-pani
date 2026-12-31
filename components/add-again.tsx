"use client";

import { useState, useTransition } from "react";
import { addAgain, undoAddAgain } from "@/app/actions/expenses";
import { categoryById } from "@/lib/categories";
import { formatPaise } from "@/lib/money";

type Item = { id: string; description: string; category: string; amountPaise: number };

// One tap adds the same personal expense again, dated today.
export function AddAgain({ items }: { items: Item[] }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ text: string; undo?: string } | null>(null);

  function add(item: Item) {
    // Not `disabled`, which would drop keyboard focus.
    if (pending) return;
    startTransition(async () => {
      const id = await addAgain(item.id);
      setResult(
        id
          ? { text: `Added ${item.description}, ${formatPaise(item.amountPaise)}.`, undo: id }
          : { text: "That expense no longer exists. Refresh and try again." },
      );
    });
  }

  function undo(id: string) {
    startTransition(async () => {
      await undoAddAgain(id);
      setResult({ text: "Removed again." });
    });
  }

  return (
    <section aria-label="Add again" className="flex flex-col gap-2.5">
      <h2 className="day">Add again</h2>
      <div className="strip -mx-5 px-5 pb-1">
        {items.map((item) => (
          <button
            key={`${item.category} ${item.description.toLowerCase()}`}
            type="button"
            aria-disabled={pending}
            aria-label={`Add ${item.description} again, ${formatPaise(item.amountPaise)}`}
            onClick={() => add(item)}
            className="glass press flex min-h-14 max-w-52 shrink-0 items-center gap-2.5 rounded-[20px] py-1.5 pr-4 pl-3 text-left aria-disabled:opacity-60"
          >
            <span aria-hidden="true" className="text-xl">
              {categoryById(item.category).emoji}
            </span>
            <span className="min-w-0 text-[14.5px] leading-tight">
              <span className="block truncate">{item.description}</span>
              <b className="block text-[17px] tabular-nums">{formatPaise(item.amountPaise)}</b>
            </span>
          </button>
        ))}
      </div>
      <div role="status" className={result ? "flex min-h-11 items-center justify-between gap-3 px-1" : "sr-only"}>
        {result && (
          <>
            <span className="min-w-0 truncate">{result.text}</span>
            {result.undo && (
              <button
                type="button"
                disabled={pending}
                onClick={() => undo(result.undo!)}
                className="min-h-11 shrink-0 px-2 font-semibold underline underline-offset-4 disabled:opacity-60"
              >
                Undo
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
