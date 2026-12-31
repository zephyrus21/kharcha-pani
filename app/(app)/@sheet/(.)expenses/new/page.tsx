import { NewExpense } from "@/components/new-expense";

export default async function NewExpenseSheet({ searchParams }: { searchParams: Promise<{ group?: string | string[] }> }) {
  return <NewExpense group={(await searchParams).group} sheet />;
}
