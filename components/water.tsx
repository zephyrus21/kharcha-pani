import type { CSSProperties } from "react";

const Wave = () => (
  <svg viewBox="0 0 800 34" preserveAspectRatio="none">
    <path fill="currentColor" d="M0 17Q50 0 100 17T200 17T300 17T400 17T500 17T600 17T700 17T800 17V34H0Z" />
  </svg>
);

// Water inside a glass. `level` is how full it is, in percent. It sloshes again whenever `amount` changes.
export function Water({ level, amount }: { level: number; amount: number }) {
  return (
    <div className="water" aria-hidden="true" style={{ "--level": level } as CSSProperties}>
      <div key={amount}>
        <Wave />
        <Wave />
      </div>
    </div>
  );
}
