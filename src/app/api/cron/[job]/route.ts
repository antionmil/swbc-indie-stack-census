import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
/* The census used to live here, and it needed `maxDuration = 300` to do it.
 * That is the shape of the problem: fingerprinting one homepage against the
 * webappanalyzer ruleset measures at ~253 ms of CPU, and 1,224 of them a night
 * is ~310 CPU-seconds, or 2.58 CPU-hours a month against a Hobby allowance of
 * 4. The survey now runs in GitHub Actions — see .github/workflows/census.yml
 * — and the only thing left in this function is a cache push.
 *
 * Nothing here should ever need 300 seconds again. If a job in this file grows
 * until it does, that is the signal it belongs in the workflow, not a bigger
 * number on this line. */
export const maxDuration = 30;
export const dynamic = "force-dynamic";

const JOBS: Record<string, () => Promise<unknown>> = {
  /* Push a freshly written survey out immediately instead of waiting for each
     page's hour to expire. The nightly workflow calls this once it has
     finished writing to Postgres; it is also the answer to "the deploy is live
     but the page is not".

     This was found in an audit: a corrected figure was deployed, the
     deployment went READY, and the live page still showed the old number —
     the CDN went on serving the previous prerender, and only a cache-busting
     query proved the new build was fine. A survey that lands at 06:00 and
     shows up at 07:00 is a site that looks broken to anybody who read it in
     between. */
  refresh: async () => {
    revalidatePath("/", "layout");
    return { revalidated: "every page" };
  },
};

/**
 * Secret-gated. The nightly workflow sends `Authorization: Bearer $CRON_SECRET`;
 * anyone else gets a 401 and no hint about which jobs exist.
 *
 * A guard is only a guard once you have fired the thing it exists to stop, so
 * this one is tested by calling it unauthenticated and watching it refuse —
 * see qa/cron.test.mts.
 */
export async function GET(req: Request, { params }: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 500 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { job } = await params;
  const fn = JOBS[job];
  if (!fn) return NextResponse.json({ error: "Unknown job" }, { status: 404 });

  const started = Date.now();
  try {
    return NextResponse.json({ ok: true, job, ms: Date.now() - started, result: await fn() });
  } catch (e) {
    return NextResponse.json(
      { ok: false, job, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
