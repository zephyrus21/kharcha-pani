import { NewExpense } from "@/components/new-expense";
import { Sheet } from "@/components/sheet";

export default async function NewExpenseSheet({ searchParams }: { searchParams: Promise<{ group?: string | string[] }> }) {
  return (
    <Sheet label="New expense">
      <NewExpense group={(await searchParams).group} sheet />
    </Sheet>
  );
}
