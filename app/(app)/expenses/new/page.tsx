import { NewExpense } from "@/components/new-expense";

export default async function NewExpensePage({ searchParams }: { searchParams: Promise<{ group?: string | string[] }> }) {
  return <NewExpense group={(await searchParams).group} />;
}
