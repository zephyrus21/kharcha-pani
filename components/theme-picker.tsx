"use client";

import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { THEME_COOKIE, type Theme } from "@/lib/theme";

const OPTIONS: { id: Theme; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

function saveThemeCookie(next: Theme) {
  document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
}

export function ThemePicker({ initial }: { initial: Theme }) {
  const router = useRouter();
  const [theme, setTheme] = useState(initial);

  function choose(next: Theme) {
    setTheme(next);
    saveThemeCookie(next);
    const apply = () => {
      document.documentElement.dataset.theme = next;
    };
    // A crossfade where the browser supports it. The refresh updates the browser bar's colour.
    if (document.startViewTransition) void document.startViewTransition(apply).finished.finally(() => router.refresh());
    else {
      apply();
      router.refresh();
    }
  }

  return (
    <fieldset>
      <legend className="pb-2 font-medium">Appearance</legend>
      <div
        className="segments glass"
        style={{ "--n": 3, "--at": OPTIONS.findIndex((o) => o.id === theme) } as CSSProperties}
      >
        {OPTIONS.map((o) => (
          <label key={o.id}>
            <input
              type="radio"
              name="theme"
              value={o.id}
              checked={theme === o.id}
              onChange={() => choose(o.id)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
