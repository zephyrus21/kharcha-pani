"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

// False when this screen was opened directly, such as from a link, so there is none before it.
function cameFromApp(): boolean {
  const { navigation } = window as { navigation?: { canGoBack: boolean } };
  return navigation?.canGoBack ?? history.length > 1;
}

// Goes back to the screen this one was opened from, and gets its numbers again because something changed.
export function useLeave(fallback: string) {
  const router = useRouter();
  return () => {
    if (!cameFromApp()) return location.replace(fallback);
    window.addEventListener("popstate", () => router.refresh(), { once: true });
    router.back();
  };
}

export function BackLink({ fallback }: { fallback: string }) {
  const router = useRouter();
  return (
    <Link
      href={fallback}
      onClick={(e) => {
        if (!cameFromApp()) return;
        e.preventDefault();
        router.back();
      }}
      className="flex min-h-11 items-center pr-3 text-base font-semibold text-ink"
    >
      ← Back
    </Link>
  );
}
