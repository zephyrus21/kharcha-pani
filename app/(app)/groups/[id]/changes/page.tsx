import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangeList } from "@/components/change-list";
import { getGroup } from "@/lib/groups";
import { getChanges } from "@/lib/history";
import { requireUser } from "@/lib/session";
import { getCategories } from "@/lib/user-categories";

export default async function GroupChangesPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [group, changes, categories] = await Promise.all([getGroup(user.id, id), getChanges(user.id, id), getCategories(user.id)]);
  if (!group) notFound();

  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pb-28">
      <header className="flex items-center gap-2 px-1">
        <Link href={`/groups/${id}`} className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink">
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Changes</h1>
      </header>
      <p className="note px-1">Expenses in {group.name} that were edited or deleted. Everyone in the group can see this.</p>
      {changes.length === 0 ? (
        <p className="px-1 py-3 text-base">Nothing has been changed yet</p>
      ) : (
        <ChangeList changes={changes} userId={user.id} categories={categories} linked />
      )}
    </main>
  );
}
