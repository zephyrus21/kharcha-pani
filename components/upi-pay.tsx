import { encode } from "uqr";
import { CopyButton } from "@/components/copy-button";
import { formatPaise } from "@/lib/money";
import { upiLink } from "@/lib/upi";

// Ways to pay one person. Nothing here can tell whether the payment went through.
export function UpiPay({ upiId, name, paise, note }: { upiId: string; name: string; paise: number | null; note: string }) {
  const link = upiLink({ upiId, name, paise, note });
  const { data, size } = encode(link, { border: 3 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");

  return (
    <section aria-label={`Pay ${name} by UPI`} className="flex flex-col gap-3 rounded-[28px] bg-chip p-4">
      <div>
        <h2 className="text-[17px] font-semibold break-words">Pay {name}</h2>
        <p className="text-[15px] break-all text-muted select-all">{upiId}</p>
      </div>
      <CopyButton text={upiId} what="UPI ID" />
      {/* No button that opens the link: UPI apps can refuse payments to a personal ID started from a website. */}
      <p className="text-center text-sm text-muted">On this phone, open your UPI app and paste the ID.</p>
      {/* Always dark on white: many scanners can't read a light code on a dark background. */}
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`UPI QR code for ${name}`}
        shapeRendering="crispEdges"
        className="mx-auto w-full max-w-52 rounded-[20px]"
      >
        <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
        <path fill="#000" d={path} />
      </svg>
      <p className="text-center text-sm text-muted">
        Scan from another phone{paise === null ? "" : ` to pay ${formatPaise(paise)}`}
      </p>
    </section>
  );
}
