"use client";

import { useSelectedLayoutSegments } from "next/navigation";
import { useEffect } from "react";

const TABS = ["", "groups", "insights", "profile"];

const REST_MS = 20_000;

// Moving water keeps the screen redrawing, so it rests (see globals.css) until the next touch.
function useRest() {
  useEffect(() => {
    const root = document.documentElement;
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      clearTimeout(timer);
      root.removeAttribute("data-resting");
      timer = setTimeout(() => root.setAttribute("data-resting", ""), REST_MS);
    };
    const events = ["pointerdown", "keydown", "scroll", "visibilitychange"];
    const options = { capture: true, passive: true };
    wake();
    events.forEach((name) => document.addEventListener(name, wake, options));
    return () => {
      clearTimeout(timer);
      root.removeAttribute("data-resting");
      events.forEach((name) => document.removeEventListener(name, wake, options));
    };
  }, []);
}

// Segments rather than the address, because an open sheet changes the address but not the screen beneath it.
export function useOnTab() {
  return TABS.includes(useSelectedLayoutSegments().filter((s) => !s.startsWith("(")).join("/"));
}

// Only the four tabs show the name; other screens get a little space.
export function AppHeader() {
  useRest();
  const onTab = useOnTab();
  if (!onTab) return <div className="h-4 shrink-0" />;
  return (
    <header className="flex h-11 shrink-0 items-end justify-center">
      <p className="relative text-[26px] leading-9 font-extrabold tracking-tight">
        KharchaPani
        <span aria-hidden="true" className="name-water">
          <span>KharchaPani</span>
        </span>
      </p>
    </header>
  );
}
