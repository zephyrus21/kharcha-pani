import Link from "next/link";
import { cookies } from "next/headers";
import { signOut } from "@/auth";
import { Avatar } from "@/components/avatar";
import { BudgetForm } from "@/components/budget-form";
import { ThemePicker } from "@/components/theme-picker";
import { UpiForm } from "@/components/upi-form";
import { recurringEnabled } from "@/lib/flags";
import { getOwnDetails } from "@/lib/accounts";
import { paiseToRupeeString } from "@/lib/money";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { requireUser } from "@/lib/session";

async function logout() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

export default async function ProfilePage() {
  const user = await requireUser();
  // Only the signed-in user's own number, and only here.
  const { phone, upiId, monthlyBudgetPaise } = await getOwnDetails(user.id);
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <main className="page flex flex-1 flex-col gap-4 px-5 pt-[46px] pb-30">
      <h1 className="sr-only">Profile</h1>
      <div className="glass flex items-center gap-4 rounded-[34px] p-5">
        <Avatar name={user.name} image={user.image} size="lg" />
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{user.name}</p>
          <p className="truncate text-sm text-muted">{phone.replace(/^\+91(\d{5})(\d{5})$/, "+91 $1 $2")}</p>
        </div>
      </div>
      <BudgetForm saved={monthlyBudgetPaise === null ? "" : paiseToRupeeString(monthlyBudgetPaise).replace(/\.00$/, "")} />
      <Link href="/categories" className="btn btn-quiet">
        Categories and their budgets
      </Link>
      <UpiForm saved={upiId} />
      <ThemePicker initial={theme} />
      {recurringEnabled() && (
        <Link
          href="/recurring"
          className="btn btn-quiet"
        >
          Repeating expenses
        </Link>
      )}
      <form action={logout}>
        <button
          type="submit"
          className="btn btn-quiet"
        >
          Sign out
        </button>
      </form>
    </main>
  );
}
