import type { CSSProperties } from "react";
import { formatPaise } from "@/lib/money";

// A large amount whose digits roll into place, and roll again when it changes.
// Keys count from the right, so units stay units when the length changes. Screen readers get plain text.
export function Amount({ paise, className = "" }: { paise: number; className?: string }) {
  const text = formatPaise(paise);
  return (
    <p
      className={`font-[750] tracking-tight tabular-nums ${className}`}
      style={{ fontSize: `min(${Math.min(66, Math.floor(700 / text.length))}px, ${Math.min(17, 180 / text.length)}vw)`, fontStretch: "82%", lineHeight: 1.1 }}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="whitespace-nowrap">
        {[...text].map((char, i) => {
          const key = text.length - i;
          return /\d/.test(char) ? (
            <span key={key} className="digit" style={{ "--d": char } as CSSProperties} />
          ) : (
            <span key={key} className="symbol" data-c={char} />
          );
        })}
      </span>
    </p>
  );
}
