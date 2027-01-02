"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { answerVoice, undoVoice } from "@/app/actions/voice";
import { useOnTab } from "@/components/app-header";
import { useSheetOpen } from "@/components/sheet";
import { formatPaise } from "@/lib/money";
import type { Draft, Outcome } from "@/lib/voice";

const DONE = { expense: "✓ Saved", payment: "✓ Payment saved", change: "✓ Changed" };

const EXAMPLES = [
  "Chai 250 and auto 120 yesterday",
  "Dinner 1800 in Flat, I paid",
  "Kal petrol 500 ka dala",
  "Ravi paid me back 500",
  "Change yesterday's chai to 300",
  "How much on food last month?",
];
const EXAMPLE_SECONDS = 3;

const MAX_SECONDS = 60;
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];

type View =
  | { name: "starting" | "listening" | "thinking" }
  | { name: "problem"; message: string }
  | { name: "results"; heard: string; results: Outcome[] };

function Water() {
  return (
    <span aria-hidden="true" className="drop-water">
      <span />
      <span />
    </span>
  );
}

// A drop of water above the bar on the four tabs. Tapped, it grows and fills with the voice.
export function VoiceButton() {
  // Leaving the tabs removes it all, so an open sheet doesn't come back with the next tab.
  return useOnTab() ? <Microphone /> : null;
}

function Microphone() {
  const sheetOpen = useSheetOpen();
  // Where the small drop is while the big one is open, which grows out of it.
  const [from, setFrom] = useState<DOMRect | null>(null);
  return (
    <>
      {/* Room to scroll the last row out from under the button. */}
      <div aria-hidden="true" className="h-16 shrink-0" />
      {!sheetOpen && (
        <div className="talk pointer-events-none fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-[28rem] justify-end px-6">
          <button
            type="button"
            aria-label="Add or ask by voice"
            onClick={(e) => setFrom(e.currentTarget.getBoundingClientRect())}
            className={`drop press pointer-events-auto size-[62px] cursor-pointer transition-[scale] duration-300 ease-(--spring) ${from ? "opacity-0" : ""}`}
          >
            <Water />
            <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="relative">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
            </svg>
          </button>
        </div>
      )}
      {from && <VoiceSheet from={from} onClose={() => setFrom(null)} />}
    </>
  );
}

function VoiceSheet({ from, onClose }: { from: DOMRect; onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const drop = useRef<HTMLButtonElement>(null);
  const stop = useRef<((send: boolean) => void) | null>(null);
  const [view, setView] = useState<View>({ name: "starting" });
  const [seconds, setSeconds] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
    const big = drop.current?.getBoundingClientRect();
    if (!big || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [x, y] = [from.x + from.width / 2 - big.x - big.width / 2, from.y + from.height / 2 - big.y - big.height / 2];
    drop.current?.animate(
      [{ transform: `translate(${x}px, ${y}px) scale(${from.width / big.width})` }, { transform: "none" }],
      { duration: 550, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }, [from]);

  useEffect(() => {
    // Turned off when the sheet closes, or before another try.
    let alive = true;

    async function send(clip: Blob) {
      setView({ name: "thinking" });
      const body = new FormData();
      body.set("audio", clip);
      try {
        const response = await fetch("/api/voice", { method: "POST", body });
        const reply = await response.json();
        if (response.ok) router.refresh();
        if (!alive) return;
        setView(response.ok ? { name: "results", ...reply } : { name: "problem", message: reply.error });
      } catch {
        // It may have been saved before the connection dropped, so saying it again could add it twice.
        router.refresh();
        if (alive) setView({ name: "problem", message: "The connection dropped. Check your latest expenses before saying it again." });
      }
    }

    async function listen() {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        if (alive) setView({ name: "problem", message: "The microphone is blocked. Allow it for this site in your phone's settings, or use +." });
        return;
      }
      const free = () => stream.getTracks().forEach((track) => track.stop());
      if (!alive) return free();

      let recorder: MediaRecorder;
      try {
        // Speech stays clear at this size, and a minute is small enough to send quickly.
        recorder = new MediaRecorder(stream, { mimeType: TYPES.find((type) => MediaRecorder.isTypeSupported(type)), audioBitsPerSecond: 32_000 });
        recorder.start();
      } catch {
        free();
        setView({ name: "problem", message: "This phone can't record here. Use + instead." });
        return;
      }
      const chunks: Blob[] = [];
      const still = followVoice(stream, (level) => drop.current?.style.setProperty("--level", level.toFixed(2)));
      const started = Date.now();
      const clock = setInterval(() => {
        const passed = Math.floor((Date.now() - started) / 1000);
        setSeconds(passed);
        if (passed >= MAX_SECONDS) stop.current?.(true);
      }, 250);
      recorder.ondataavailable = (e) => chunks.push(e.data);
      stop.current = (keep) => {
        stop.current = null;
        clearInterval(clock);
        still();
        recorder.onstop = () => {
          free();
          if (keep && alive) void send(new Blob(chunks, { type: recorder.mimeType }));
        };
        // A phone call or a pulled headset may have stopped it already.
        if (recorder.state === "inactive") recorder.onstop(new Event("stop"));
        else recorder.stop();
      };
      setSeconds(0);
      setView({ name: "listening" });
    }

    void listen();
    return () => {
      alive = false;
      stop.current?.(false);
    };
  }, [attempt, router]);

  const close = () => dialog.current?.close();
  const again = () => {
    setView({ name: "starting" });
    setAttempt(attempt + 1);
  };
  const busy = view.name === "thinking";
  const over = view.name === "results" || view.name === "problem";

  return (
    <dialog
      ref={dialog}
      // Takes the focus itself, so no outline is drawn around the drop until a keyboard is used.
      autoFocus
      aria-label="Add or ask by voice"
      onClose={onClose}
      // Once it is sent it will be saved, so this stays to show what was added.
      onCancel={(e) => busy && e.preventDefault()}
      // A stray tap while speaking must not throw the clip away.
      onClick={(e) => over && e.target === e.currentTarget && close()}
      className="voice"
    >
      {view.name === "results" ? (
        <Results heard={view.heard} first={view.results} onClose={close} onAgain={again} />
      ) : view.name === "problem" ? (
        <div className="voice-results">
          <p role="alert" className="voice-card text-[19px] font-semibold">
            {view.message}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={close} className="btn voice-quiet">
              Close
            </button>
            <button type="button" onClick={again} className="btn">
              Try again
            </button>
          </div>
        </div>
      ) : (
        <div className="flex h-full flex-col items-center justify-center px-6 text-center">
          <p aria-hidden="true" className="flex h-[4.2rem] items-end text-2xl leading-8 font-semibold">
            {view.name === "listening" && `“${EXAMPLES[Math.floor(seconds / EXAMPLE_SECONDS) % EXAMPLES.length]}”`}
          </p>
          <button
            ref={drop}
            type="button"
            aria-label={view.name === "listening" ? "Done" : "Please wait"}
            aria-disabled={view.name !== "listening"}
            onClick={() => stop.current?.(true)}
            className={`drop drop-big my-9 ${busy ? "drop-busy" : ""}`}
          >
            <Water />
            {view.name === "listening" && (
              <b className="relative text-[42px] leading-none font-extrabold tabular-nums">0:{String(Math.min(seconds, 59)).padStart(2, "0")}</b>
            )}
          </button>
          <p role="status" className="text-lg font-semibold">
            {busy ? "Working it out…" : view.name === "listening" ? <><span className="sr-only">Listening. </span>Tap the drop when you&apos;re done</> : "Starting the microphone…"}
          </p>
          <button type="button" onClick={close} className={`mt-3 min-h-11 cursor-pointer px-5 font-semibold ${busy ? "invisible" : ""}`}>
            Cancel
          </button>
        </div>
      )}
    </dialog>
  );
}

// Calls back with how loud the voice is, from 0 to 1. Without it the water only ripples.
function followVoice(stream: MediaStream, onLevel: (level: number) => void): () => void {
  try {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let level = 0;
    let frame = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(samples);
      const loud = Math.sqrt(samples.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / samples.length);
      level = level * 0.8 + Math.min(1, loud * 5) * 0.2;
      onLevel(level);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      void context.close();
    };
  } catch {
    return () => {};
  }
}

function Results({ heard, first, onClose, onAgain }: { heard: string; first: Outcome[]; onClose: () => void; onAgain: () => void }) {
  const [results, setResults] = useState(first);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const saved = results.filter((r) => r.kind === "saved");
  const asking = results.some((r) => r.kind === "ask");

  function answer(index: number, draft: Draft) {
    if (pending) return;
    startTransition(async () => {
      try {
        const outcome = await answerVoice(draft);
        setResults((now) => now.map((r, i) => (i === index ? outcome : r)));
        setError("");
      } catch {
        setError("Couldn't reach the server. Check your latest expenses, then try again.");
      }
    });
  }

  function undo() {
    if (pending) return;
    startTransition(async () => {
      try {
        await undoVoice(saved.map((r) => r.undo));
        onClose();
      } catch {
        setError("Couldn't undo. Check your connection and try again.");
      }
    });
  }

  const only = saved.every((r) => r.what === saved[0].what) ? saved[0]?.what : undefined;
  const answered = results.some((r) => r.kind === "answer");
  const title =
    saved.length > 1
      ? only === "expense"
        ? `Added ${saved.length} expenses`
        : `Saved ${saved.length} things`
      : saved.length === 1
        ? { expense: "Added", payment: "Payment saved", change: "Changed" }[saved[0].what]
        : asking
          ? "One more thing"
          : answered
            ? "Here you go"
            : results.length > 0
              ? "That didn't work"
              : "I can't help with that yet";

  return (
    <div className="voice-results">
      <h2 role="status" className="sr-only">
        {title}
      </h2>
      <p className="px-1.5 font-medium">You said “{heard}”</p>
      {results.length === 0 && (
        <div className="voice-card rise">
          <b className="block text-[19px]">{title}</b>
          <p className="text-muted">Say what you spent, who paid you back, what to change, or ask what you spent and who owes whom.</p>
        </div>
      )}
      <ul className="flex flex-col gap-2.5">
        {results.map((r, i) => (
          <li key={i} className="voice-card rise">
            {r.kind === "answer" ? (
              <div>
                <b className="block text-[26px] leading-8 tabular-nums">{r.title}</b>
                {r.lines.map((line) => (
                  <span key={line} className="note block">
                    {line}
                  </span>
                ))}
                {r.href && (
                  <Link href={r.href} className="-mb-2 flex min-h-11 items-center text-[15px] font-semibold underline underline-offset-4" onClick={onClose}>
                    {r.href.startsWith("/groups/") ? "See group" : "See expenses"}
                  </Link>
                )}
              </div>
            ) : r.kind === "failed" ? (
              <p>
                <b className="block text-[17px]">{r.note}</b>
                <span className="font-medium text-owe">{r.message}</span>
              </p>
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="icon shrink-0">
                    {r.emoji}
                  </span>
                  <p className="min-w-0 flex-1">
                    <b className="block text-[17px]">{r.note}</b>
                    <span className="note">{r.detail}</span>
                  </p>
                  {r.paise !== null && <b className="text-xl tabular-nums">{formatPaise(r.paise)}</b>}
                </div>
                {r.kind === "saved" ? (
                  <div className="-mt-1 -mb-2 flex items-center justify-between pl-14 text-[15px] font-semibold">
                    <span className="text-owed">{DONE[r.what]}</span>
                    <Link href={r.href} aria-label={r.what === "payment" ? undefined : `Edit ${r.note}`} onClick={onClose} className="flex min-h-11 items-center pl-6">
                      {r.what === "payment" ? "See group" : "Edit"}
                    </Link>
                  </div>
                ) : (
                  <form
                    className="mt-2.5 flex flex-col gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const amount = new FormData(e.currentTarget).get("amount");
                      if (typeof amount === "string") answer(i, { ...r.draft, amount } as Draft);
                    }}
                  >
                    <p className="font-semibold">{r.question}</p>
                    {r.choices.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {r.choices.map((c, n) => (
                          <button key={n} type="button" disabled={pending} onClick={() => answer(i, c.draft)} className="btn btn-small max-w-full disabled:opacity-60">
                            <span className="truncate">{c.label}</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <input name="amount" required inputMode="decimal" autoComplete="off" aria-label={`Amount for ${r.note}`} placeholder="₹ amount" className="field min-w-0 flex-1" />
                        <button type="submit" disabled={pending} className="btn w-auto! min-h-[3.25rem]! disabled:opacity-60">
                          Add
                        </button>
                      </div>
                    )}
                  </form>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="voice-card font-medium text-owe">
          {error}
        </p>
      )}
      <div className="grid grid-cols-[1fr_1.5fr] gap-2.5">
        {saved.length > 0 ? (
          <button type="button" disabled={pending} onClick={undo} className="btn voice-quiet disabled:opacity-60">
            {saved.length > 1 ? "Undo all" : "Undo"}
          </button>
        ) : (
          <button type="button" disabled={pending} onClick={onAgain} className="btn voice-quiet disabled:opacity-60">
            Say again
          </button>
        )}
        <button type="button" onClick={onClose} className={`btn ${asking ? "voice-quiet" : ""}`}>
          {asking ? "Skip it" : "Done"}
        </button>
      </div>
    </div>
  );
}
