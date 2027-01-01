"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { answerVoice, undoVoice } from "@/app/actions/voice";
import { useOnTab } from "@/components/app-header";
import { useSheetOpen } from "@/components/sheet";
import { formatPaise } from "@/lib/money";
import type { Draft, Outcome } from "@/lib/voice";

const MAX_SECONDS = 60;
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"];

type View =
  | { name: "starting" | "listening" | "thinking" }
  | { name: "problem"; message: string }
  | { name: "results"; heard: string; results: Outcome[] };

// The microphone above the bar on the four tabs, and the sheet it opens.
export function VoiceButton() {
  // Leaving the tabs removes it all, so an open sheet doesn't come back with the next tab.
  return useOnTab() ? <Microphone /> : null;
}

function Microphone() {
  const sheetOpen = useSheetOpen();
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Room to scroll the last row out from under the button. */}
      <div aria-hidden="true" className="h-16 shrink-0" />
      {!sheetOpen && (
        <div className="talk pointer-events-none fixed inset-x-0 bottom-0 z-10 mx-auto flex max-w-[28rem] justify-end px-6">
          <button
            type="button"
            aria-label="Add by voice"
            onClick={() => setOpen(true)}
            className="press pointer-events-auto flex size-14 cursor-pointer items-center justify-center rounded-full bg-act text-on-act shadow-[0_10px_24px_-8px_var(--color-drop)] transition-[scale] duration-300 ease-(--spring)"
          >
            <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
            </svg>
          </button>
        </div>
      )}
      {open && <VoiceSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function VoiceSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const sea = useRef<HTMLDivElement>(null);
  const stop = useRef<((send: boolean) => void) | null>(null);
  const [view, setView] = useState<View>({ name: "starting" });
  const [seconds, setSeconds] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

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
      const still = followVoice(stream, (level) => sea.current?.style.setProperty("--level", level.toFixed(2)));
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
  const busy = view.name === "thinking";

  return (
    <dialog
      ref={dialog}
      aria-label="Add by voice"
      onClose={onClose}
      // Once it is sent it will be saved, so the sheet stays to show what was added.
      onCancel={(e) => busy && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && !busy && close()}
      className="glass sheet"
    >
      {view.name === "results" ? (
        <Results heard={view.heard} first={view.results} onClose={close} onAgain={() => { setView({ name: "starting" }); setAttempt(attempt + 1); }} />
      ) : view.name === "problem" ? (
        <div className="flex flex-col gap-4 p-[22px]">
          <p role="alert" className="text-[19px] font-semibold">
            {view.message}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={close} className="btn btn-quiet">
              Close
            </button>
            <button type="button" onClick={() => { setView({ name: "starting" }); setAttempt(attempt + 1); }} className="btn">
              Try again
            </button>
          </div>
        </div>
      ) : (
        <div className="relative flex h-[min(430px,70dvh)] flex-col p-[22px]">
          <div ref={sea} aria-hidden="true" className={`sea ${busy ? "sea-busy" : ""}`}>
            <div />
            <div />
          </div>
          <div className="relative flex min-h-11 items-center justify-between">
            <h2 role="status" className="text-[21px] font-bold">
              {busy ? "Working it out…" : view.name === "listening" ? "Listening" : "Starting the microphone…"}
            </h2>
            {!busy && (
              <button type="button" onClick={close} className="min-h-11 cursor-pointer pl-6 font-semibold">
                Cancel
              </button>
            )}
          </div>
          {!busy && (
            <ul className="relative mt-1 flex flex-col gap-1 text-[17px] text-muted">
              <li>“Chai 250 and auto 120 yesterday”</li>
              <li>“Dinner 1800 in Flat, I paid”</li>
              <li>“Kal petrol 500 ka dala”</li>
            </ul>
          )}
          {view.name === "listening" && (
            <div className="relative mt-auto flex flex-col gap-3">
              <p className="text-center text-[17px] font-semibold tabular-nums">0:{String(Math.min(seconds, 59)).padStart(2, "0")}</p>
              <button type="button" autoFocus onClick={() => stop.current?.(true)} className="btn">
                Done
              </button>
            </div>
          )}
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
        await undoVoice(saved.map((r) => r.id));
        onClose();
      } catch {
        setError("Couldn't undo. Check your connection and try again.");
      }
    });
  }

  const title = saved.length > 1 ? `Added ${saved.length} expenses` : saved.length === 1 ? "Added" : asking ? "One more thing" : results.length > 0 ? "Not added" : "No expense in that";

  return (
    <div className="flex max-h-[inherit] flex-col gap-3 overflow-x-hidden overflow-y-auto p-[22px]">
      <div>
        <h2 role="status" className="text-[21px] font-bold">
          {title}
        </h2>
        <p className="text-muted">You said “{heard}”</p>
      </div>
      <ul className="flex flex-col gap-2.5">
        {results.map((r, i) => (
          <li key={i} className="rise rounded-3xl bg-chip px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--color-line)]">
            {r.kind === "failed" ? (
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
                  <div className="mt-2.5 flex items-center justify-between border-t border-line pt-1 text-[15px] font-semibold">
                    <span className="text-owed">✓ Saved</span>
                    <Link href={`/expenses/${r.id}`} aria-label={`Edit ${r.note}`} className="flex min-h-11 items-center pl-6">
                      Edit
                    </Link>
                  </div>
                ) : (
                  <form
                    className="mt-2.5 flex flex-col gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const amount = new FormData(e.currentTarget).get("amount");
                      if (typeof amount === "string") answer(i, { ...r.draft, amount });
                    }}
                  >
                    <p className="font-semibold">{r.question}</p>
                    {r.choices.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {r.choices.map((c) => (
                          <button key={c.id} type="button" disabled={pending} onClick={() => answer(i, { ...r.draft, groupId: c.id })} className="btn btn-small max-w-full disabled:opacity-60">
                            <span className="truncate">{c.name}</span>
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
        <p role="alert" className="text-sm font-medium text-owe">
          {error}
        </p>
      )}
      <div className="grid grid-cols-[1fr_1.5fr] gap-2.5">
        {saved.length > 0 ? (
          <button type="button" disabled={pending} onClick={undo} className="btn btn-quiet disabled:opacity-60">
            {saved.length > 1 ? "Undo all" : "Undo"}
          </button>
        ) : (
          <button type="button" disabled={pending} onClick={onAgain} className="btn btn-quiet disabled:opacity-60">
            Say again
          </button>
        )}
        <button type="button" onClick={onClose} className={`btn ${asking ? "btn-quiet" : ""}`}>
          {asking ? "Skip it" : "Done"}
        </button>
      </div>
    </div>
  );
}
