"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { removeCategoryAction, saveCategoryAction } from "@/app/actions/categories";
import { BudgetBar } from "@/components/budget-bar";
import { symbols, type Category } from "@/lib/categories";
import { formatPaise, paiseToRupeeString } from "@/lib/money";

type Item = Category & { paise: number };

const IDEAS = [
  ["🐶", "Dog"],
  ["🎁", "Gift"],
  ["📚", "Books"],
  ["🏋️", "Gym"],
  ["👶", "Baby"],
  ["✂️", "Scissors"],
];

export function CategoryList({ items, children }: { items: Item[]; children: ReactNode }) {
  const add = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<Item | "new" | null>(null);

  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pb-30">
      <header className="flex items-center justify-between px-1">
        <Link href="/profile" className="flex min-h-11 items-center pr-3 font-semibold">
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Categories</h1>
        <button ref={add} type="button" onClick={() => setOpen("new")} className="flex min-h-11 cursor-pointer items-center pl-6 font-semibold">
          Add
        </button>
      </header>

      {children}

      <ul className="glass pane flex flex-col">
        {items.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => setOpen(c)} className="flex w-full cursor-pointer items-center gap-3 py-3 text-left">
              <span aria-hidden="true" className="icon shrink-0">
                {c.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="max-w-full min-w-24 flex-1 truncate font-semibold">{c.label}</span>
                  <span className={`shrink-0 text-[15px] tabular-nums ${c.budgetPaise !== null && c.paise > c.budgetPaise ? "font-bold text-owe" : "text-muted"}`}>
                    {formatPaise(c.paise)}
                    {c.budgetPaise !== null && ` of ${formatPaise(c.budgetPaise)}`}
                  </span>
                </span>
                {c.budgetPaise === null ? (
                  <span className="note">No budget</span>
                ) : (
                  <span className="mt-1.5 block">
                    <BudgetBar paise={c.paise} budgetPaise={c.budgetPaise} />
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {open && <Editor key={open === "new" ? "new" : open.id} item={open === "new" ? null : open} onClose={() => setOpen(null)} onRemoved={() => add.current?.focus()} />}
    </main>
  );
}

function Editor({ item, onClose, onRemoved }: { item: Item | null; onClose: () => void; onRemoved: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [emoji, setEmoji] = useState(item?.emoji ?? "🏷️");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const start = useRef<HTMLElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // Otherwise the browser focuses Cancel, and iOS draws a box around it.
    start.current?.focus();
  }, []);

  function run(action: () => Promise<{ error?: string }>, done?: () => void) {
    if (pending) return;
    startTransition(async () => {
      const result = await action();
      setError(result.error);
      // Closing it, rather than only removing it, gives focus back to the button that opened it.
      if (result.error) return;
      dialog.current?.close();
      done?.();
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="category-heading"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="glass sheet"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(() => saveCategoryAction(item?.id ?? null, data));
        }}
        className="flex flex-col gap-3 overflow-x-hidden overflow-y-auto p-[22px]"
      >
        <div className="flex items-center justify-between">
          <h2 id="category-heading" ref={item ? (el) => void (start.current = el) : undefined} tabIndex={-1} className="outline-none text-[17px] font-semibold">
            {item ? "Edit category" : "New category"}
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} className="-my-2 min-h-11 cursor-pointer pl-6 font-semibold">
            Cancel
          </button>
        </div>
        <div className="grid grid-cols-[78px_minmax(0,1fr)] gap-2.5">
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-sm text-muted">Emoji</span>
            {/* Typing another emoji replaces the one that is there. */}
            <input
              name="emoji"
              autoComplete="off"
              value={emoji}
              onChange={(e) => {
                const typed = symbols(e.target.value);
                setEmoji(typed.find((s) => s !== emoji) ?? typed[0] ?? "");
              }}
              className="field px-0! text-center text-2xl!"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-sm text-muted">Name</span>
            <input name="name" required maxLength={30} autoComplete="off" ref={item ? undefined : (el) => void (start.current = el)} placeholder="Pets" defaultValue={item?.label} className="field" />
          </label>
        </div>
        <div role="group" aria-label="Emoji ideas" className="flex justify-between">
          {IDEAS.map(([symbol, label]) => (
            <button
              key={symbol}
              type="button"
              aria-label={label}
              onClick={() => setEmoji(symbol)}
              className="press size-11 cursor-pointer rounded-[14px] bg-chip text-xl shadow-[inset_0_0_0_1px_var(--color-line)]"
            >
              {symbol}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted">Monthly budget (₹)</span>
          <input
            name="budget"
            inputMode="decimal"
            autoComplete="off"
            placeholder="No budget"
            defaultValue={item?.budgetPaise ? paiseToRupeeString(item.budgetPaise).replace(/\.00$/, "") : ""}
            className="field"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm font-medium text-owe">
            {error}
          </p>
        )}
        <button type="submit" aria-disabled={pending} className="btn aria-disabled:opacity-60">
          {pending ? "Saving…" : "Save"}
        </button>
        {item && item.id !== "other" && (
          <>
            <button
              type="button"
              onClick={() => window.confirm(`Remove ${item.label}?`) && run(() => removeCategoryAction(item.id), onRemoved)}
              className="min-h-11 cursor-pointer font-semibold text-owe"
            >
              Remove category
            </button>
            <p className="text-sm text-muted">
              Old expenses keep this category. You just can&apos;t pick it for new ones. Add the same name again to bring it back.
            </p>
          </>
        )}
      </form>
    </dialog>
  );
}
