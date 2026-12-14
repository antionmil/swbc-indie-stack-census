/**
 * The cron gate, tested by attempting what it exists to stop.
 *
 * Day 1 of this run shipped a rate limiter that compiled, deployed and did
 * nothing: 95 parallel requests against a limit of 80 all returned 200. The
 * lesson was not about rate limiters. Anything meant to PREVENT something has
 * to be fired at.
 *
 * Usage: pnpm qa:cron <base-url>   (defaults to the local dev server)
 *
 * Set CRON_SECRET in the environment to also fire the AUTHENTICATED probe. It
 * is the one that matters now: the census was moved to GitHub Actions to stop
 * it costing two thirds of the account's monthly CPU, and "it is not scheduled
 * any more" is a claim about a config file. The probe proves the job is not
 * reachable at all, by presenting a valid secret and watching it 404.
 */
const base = process.argv[2] ?? "http://localhost:3000";
let failures = 0;

async function expect(label: string, url: string, init: RequestInit, want: number) {
  const r = await fetch(url, init);
  const got = r.status;
  const pass = got === want;
  if (!pass) failures++;
  console.log(`  ${pass ? "ok  " : "FAIL"}  ${label.padEnd(52)} want ${want}, got ${got}`);
}

console.log(`firing at ${base}\n`);
await expect("no Authorization header", `${base}/api/cron/refresh`, {}, 401);
await expect("wrong secret", `${base}/api/cron/refresh`, { headers: { authorization: "Bearer not-the-secret" } }, 401);
await expect("unknown job, wrong secret — refused before the lookup", `${base}/api/cron/nope`, { headers: { authorization: "Bearer not-the-secret" } }, 401);
await expect("secret in a query string instead", `${base}/api/cron/refresh?secret=x`, {}, 401);

const secret = process.env.CRON_SECRET;
if (secret) {
  const auth = { headers: { authorization: `Bearer ${secret}` } };
  await expect("census, WITH a valid secret — must be gone", `${base}/api/cron/census`, auth, 404);
  await expect("refresh, with a valid secret — must still work", `${base}/api/cron/refresh`, auth, 200);
} else {
  console.log("\n  (CRON_SECRET not set — skipped the authenticated probe that proves the census is gone)");
}

console.log(failures === 0 ? "\ncron gate: PASS — every unauthorised shape was refused" : `\ncron gate: ${failures} FAILURES`);
process.exitCode = failures === 0 ? 0 : 1;
