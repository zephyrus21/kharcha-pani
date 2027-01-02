import { auth } from "@/auth";
import { voiceEnabled } from "@/lib/flags";
import { placeDraft, takeClip, voiceContext, type Outcome } from "@/lib/voice";
import { hear, understand } from "@/lib/voice-ai";

export const maxDuration = 60;

const MAX_BYTES = 3_000_000;

const problem = (error: string, status: number) => Response.json({ error }, { status });

// Takes a clip and does everything in it that is clear: saves, changes and answers. The clip and its text are not kept.
export async function POST(request: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return problem("Log in again to add by voice.", 401);
  if (!voiceEnabled()) return problem("Adding by voice is turned off.", 404);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return problem("That was too long. Try a shorter one.", 413);

  const audio = (await request.formData().catch(() => null))?.get("audio");
  if (!(audio instanceof File) || audio.size === 0) return problem("Nothing was recorded. Try again.", 400);
  if (audio.size > MAX_BYTES) return problem("That was too long. Try a shorter one.", 413);

  const context = await voiceContext(userId);
  if (!(await takeClip(userId, context.today))) return problem("You've used today's voice limit. Use + until tomorrow.", 429);

  let heard: string;
  let drafts;
  try {
    heard = await hear(audio, context);
    if (heard === "") return problem("I didn't hear anything. Try again a little closer.", 422);
    drafts = await understand(heard, userId, context);
  } catch (error) {
    // Only the kind of failure, never what was said.
    console.error("voice:", error instanceof Error ? `${error.name} ${error.message.slice(0, 200)}` : "unknown");
    return problem("Voice isn't working right now. Nothing was added. Try again, or use +.", 502);
  }

  const results: Outcome[] = [];
  for (const draft of drafts) {
    // One that breaks must not hide the ones already saved.
    results.push(
      await placeDraft(userId, draft, context).catch((): Outcome => ({ kind: "failed", note: "Something went wrong", message: "Couldn't do one of these. Check your latest expenses, then try it again." })),
    );
  }
  return Response.json({ heard, results });
}
