"use client";

import { startTransition, useActionState, useState } from "react";
import { saveUpiId } from "@/app/actions/profile";
import { upiIdFromQr } from "@/lib/upi";

// Reads the QR code on this device. The picture is never sent anywhere.
async function readQr(file: File): Promise<string | null> {
  const [{ default: jsQR }, bitmap] = await Promise.all([import("jsqr"), createImageBitmap(file)]);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  // A code can be easier to find at one size than another.
  for (const longest of [1200, 600]) {
    const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(data, width, height);
    if (found) return upiIdFromQr(found.data);
  }
  return null;
}

export function UpiForm({ saved }: { saved: string | null }) {
  const [state, formAction, pending] = useActionState(saveUpiId, {});
  const [upiId, setUpiId] = useState(saved ?? "");
  // What the last picture gave. Cleared on typing and on saving.
  const [picture, setPicture] = useState<{ ok: boolean; text: string } | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    const id = await readQr(file).catch(() => null);
    if (id) setUpiId(id);
    setPicture(
      id
        ? { ok: true, text: "Found this in your QR code. Check it, then save." }
        : { ok: false, text: "No UPI QR code found in that picture. Try a clearer one, or type your UPI ID." },
    );
  }

  function submit(value: string) {
    setPicture(null);
    const data = new FormData();
    data.set("upiId", value);
    startTransition(() => formAction(data));
  }

  const message = picture ?? (state.error ? { ok: false, text: state.error } : state.done ? { ok: true, text: state.done } : null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(upiId);
      }}
      className="glass flex flex-col gap-3 rounded-[34px] p-5"
    >
      <h2 className="text-[17px] font-medium">Get paid by UPI</h2>
      <label className="flex flex-col gap-1">
        <span className="text-sm text-muted">UPI ID</span>
        <input
          name="upiId"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="name@bank"
          value={upiId}
          onChange={(e) => {
            setUpiId(e.target.value);
            setPicture(null);
          }}
          className="field"
        />
      </label>
      {message && (
        <p
          key={message.text}
          role={message.ok ? "status" : "alert"}
          className={`text-sm font-medium ${message.ok ? "text-owed" : "nudge text-owe"}`}
        >
          {message.text}
        </p>
      )}
      <label className="btn btn-quiet cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-act">
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            // Lets the same picture be chosen again.
            e.target.value = "";
          }}
        />
        Choose QR picture
      </label>
      <button type="submit" disabled={pending || upiId.trim() === ""} className="btn disabled:opacity-60">
        {pending ? "Saving…" : "Save UPI ID"}
      </button>
      {saved && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setUpiId("");
            submit("");
          }}
          className="min-h-11 text-base font-semibold text-owe"
        >
          Remove
        </button>
      )}
      <p className="text-sm text-muted">People in your groups can see this when they pay you. The picture stays on your phone.</p>
    </form>
  );
}
