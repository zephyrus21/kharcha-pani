import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AuthForm } from "@/components/auth-form";
import { safeNext } from "@/lib/invite";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const target = safeNext(next);
  const session = await auth();
  if (session?.user) redirect(target);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 px-5 pb-[env(safe-area-inset-bottom)]">
      <h1 className="text-4xl font-black text-ink">Kharcha Pani</h1>
      <AuthForm mode="signup" next={target} />
    </main>
  );
}
