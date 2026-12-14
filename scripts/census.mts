/**
 * A census run from the command line — the same function the nightly job
 * calls, so the seeded survey and every later one are drawn by one
 * implementation. Needs DATABASE_URL.
 *
 * This is the ONLY way a survey runs now. It used to also be reachable as a
 * Vercel cron at /api/cron/census; that job was moved to GitHub Actions
 * (.github/workflows/census.yml) because fingerprinting 1,224 sites costs
 * about 310 CPU-seconds a night, which is two thirds of a Hobby account's
 * whole monthly compute allowance.
 *
 * `--conditions=react-server` is load-bearing (it is in the pnpm script). The
 * database module imports `server-only`, whose default export exists to throw —
 * that is the whole point of it, and it is what stops the connection string
 * being pulled into a client bundle. Under that condition the package resolves
 * to the empty module instead, which is exactly how Next resolves it on the
 * server. Without the flag this script dies with "cannot be imported from a
 * Client Component".
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { runCensus } from "../src/lib/run";

try {
  process.loadEnvFile(".env.local");
} catch {
  // already in the environment, which is how CI has it
}

const s = await runCensus();
const headline =
  `run ${String(s.run).padStart(3, "0")}: ${s.fetched} sites answered, ${s.findings} findings, ` +
  `+${s.changes.added} / -${s.changes.removed} changes, ${(s.ms / 1000).toFixed(1)}s`;
console.log(headline);
if (s.failed.length) console.log(`did not answer: ${s.failed.join(", ")}`);

/* `data/` holds nothing but the file written on the next line, and git does
 * not track an empty directory — so the folder exists on this laptop and on no
 * runner anywhere. The first CI run surveyed all 1,224 sites, wrote every row
 * to Postgres, and then died on ENOENT here. Day 4 of this challenge lost a
 * deploy to the identical mistake. Create the directory; never assume it. */
mkdirSync("data", { recursive: true });

/* The run's own record, committed by the workflow.
 *
 * It is the heartbeat too: GitHub disables a scheduled workflow after 60 days
 * with no repository activity, and a repo that only crawls never commits
 * anything by itself. Keep the failed list OUT of the file — it is a different
 * set of flaky sites every night, so including it would produce a commit every
 * single run and tell the reader nothing. */
writeFileSync(
  "data/last-run.md",
  `${headline}\n\n` +
    `- survey: ${s.run}\n` +
    `- sites that answered: ${s.fetched}\n` +
    `- sites that did not: ${s.failed.length}\n` +
    `- findings: ${s.findings}\n` +
    `- changes: +${s.changes.added} / -${s.changes.removed}\n` +
    `- surveys pruned: ${s.pruned}\n` +
    `- took: ${(s.ms / 1000).toFixed(1)}s\n`,
);

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### ${headline}\n\n` +
      (s.failed.length
        ? `<details><summary>${s.failed.length} did not answer</summary>\n\n${s.failed.join(", ")}\n\n</details>\n`
        : "every site answered\n"),
  );
}
