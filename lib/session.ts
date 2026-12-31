import { redirect } from "next/navigation";
import { auth } from "../auth.ts";

export async function requireUser(next?: string): Promise<{
  id: string;
  name: string;
  image: string | null;
}> {
  const session = await auth();
  if (!session?.user?.id)
    redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return {
    id: session.user.id,
    name: session.user.name ?? "",
    image: session.user.image ?? null,
  };
}
