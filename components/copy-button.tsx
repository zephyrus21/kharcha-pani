"use client";

import { useState } from "react";

export function CopyButton({ text, what = "link", quiet = false }: { text: string; what?: string; quiet?: boolean }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
      setTimeout(() => setStatus("idle"), 2000);
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={copy}
        className={`btn ${quiet ? "btn-quiet" : ""}`}
      >
        {status === "copied" ? "Copied" : `Copy ${what}`}
      </button>
      <p aria-live="polite" className={status === "failed" ? "text-sm text-muted" : "sr-only"}>
        {status === "copied" && "Copied"}
        {status === "failed" && `Copy failed. ${quiet ? "Use Share on WhatsApp" : `Select the ${what} above`}.`}
      </p>
    </div>
  );
}
