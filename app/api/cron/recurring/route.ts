import { todayIST } from "@/lib/dates";
import { isCronRequest } from "@/lib/cron";
import { recurringEnabled } from "@/lib/flags";
import { runDue } from "@/lib/recurring";

// Called once a day by Vercel Cron (see vercel.json). Vercel sends the CRON_SECRET as a bearer token.
export async function GET(request: Request) {
  if (!isCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  if (!recurringEnabled()) return Response.json({ disabled: true });
  const result = await runDue(todayIST());
  return Response.json(result, { status: result.failed > 0 ? 500 : 200 });
}
