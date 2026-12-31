import Link from "next/link";
import { GroupForm } from "@/components/group-form";
import { requireUser } from "@/lib/session";

export default async function NewGroupPage() {
  await requireUser();

  return (
    <main className="flex flex-1 flex-col gap-6 px-5 pt-4 pb-6">
      <header className="flex items-center gap-2 px-1">
        <Link href="/groups" className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink">
          ← Back
        </Link>
        <h1 className="text-xl font-bold">New group</h1>
      </header>
      <GroupForm />
    </main>
  );
}
