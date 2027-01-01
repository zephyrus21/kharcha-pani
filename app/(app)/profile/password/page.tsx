import Link from "next/link";
import { PasswordForm } from "@/components/password-form";
import { getOwnDetails } from "@/lib/accounts";
import { requireUser } from "@/lib/session";

export default async function PasswordPage() {
  const user = await requireUser();
  const { phone } = await getOwnDetails(user.id);

  return (
    <main className="flex flex-1 flex-col gap-6 px-5 pb-6">
      <header className="flex items-center gap-2 px-1">
        <Link href="/profile" className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink">
          ← Back
        </Link>
        <h1 className="text-xl font-bold">Change password</h1>
      </header>
      <PasswordForm phone={phone} />
    </main>
  );
}
