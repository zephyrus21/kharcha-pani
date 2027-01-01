import Form from "next/form";
import Link from "next/link";
import { ExpenseDays } from "@/components/expense-days";
import { todayIST } from "@/lib/dates";
import { MAX_FOUND, searchSpending } from "@/lib/insights";
import { formatPaise } from "@/lib/money";
import { getCategories } from "@/lib/user-categories";

export function SearchBox({ search }: { search?: string }) {
  return (
    <Form action="/insights" role="search">
      <input
        type="search"
        name="q"
        aria-label="Search expenses"
        placeholder="Search note, person or amount"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={100}
        defaultValue={search}
        className="field"
      />
    </Form>
  );
}

// Takes the place of the charts. Looks through every month, whatever the filters were.
export async function SearchResults({ userId, search }: { userId: string; search: string }) {
  const categories = await getCategories(userId);
  const found = await searchSpending(userId, search, categories);
  const items = found.slice(0, MAX_FOUND);
  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pt-2 pb-30">
      <h1 className="sr-only">Search results</h1>
      <SearchBox key={search} search={search} />
      <div className="flex min-h-11 items-center justify-between gap-3 px-1">
        <p role="status">
          {found.length > MAX_FOUND ? (
            `Newest ${MAX_FOUND}. Add a word to narrow it down.`
          ) : (
            <>
              {items.length === 0 ? "Nothing found" : `${items.length} found, `}
              {items.length > 0 && (
                <b className="tabular-nums">{formatPaise(items.reduce((sum, item) => sum + item.sharePaise, 0))}</b>
              )}
            </>
          )}
        </p>
        <Link href="/insights" className="flex min-h-11 shrink-0 items-center font-semibold">
          Clear
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="glass rounded-[34px] p-6 text-muted">
          Try fewer words. You can search by note, category, group, who paid, or an exact amount like 650.
        </p>
      ) : (
        <ExpenseDays items={items} categories={categories} year={todayIST().slice(0, 4)} />
      )}
    </main>
  );
}
