// Tier 2: a real clerk serve, real git and the pinned srs CLI against a real programme checkout. Every GET operation's live
// response is validated against api/openapi.json (conformance on live output, not fixtures). Needs SRS_CLI_PATH and, for the
// GitHub-reading operations (desk, ground, queue, the desk snapshot), GH_TOKEN or a logged-in gh.
//   node test/integration/serve.int.mjs <programme checkout>   (npm run test:integration -- <programme>)
import { createServer, request } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEC, createService, execClerk, allowedHosts } from '../../scripts/serve.mjs';
import { createSync, execRun } from '../../lib/adapters/sync.mjs';
import { routes } from '../../lib/practice/api.mjs';
import { specValidator } from '../lib/spec-validate.mjs';
import { isRateLimited, verdict } from '../lib/rate-limit.mjs';

const live = resolve(process.argv[2] ?? '');
if (!process.argv[2]) { console.error('usage: serve.int.mjs <programme checkout>'); process.exit(2); }
const clerkDir = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
// pull: false: the test reads the checkouts as they stand, never fast-forwarding anyone's working copy
// The desk refuses a checkout behind origin (clerk#318). This test reads the checkout as it stands, and the programme can gain a
// commit during the six-minute job, so its desk read says so with --allow-stale: conformance is tested here, never freshness.
const run = (cmd, args, o) => execRun(cmd, args.includes('desk') ? [...args, '--allow-stale'] : args, o);
const sync = createSync({ live, clerkDir, stateDir: mkdtempSync(join(tmpdir(), 'clerk-int-')), everyMinutes: 0, pull: false, run });
const hosts = new Set();
const server = createServer(createService({ clerk: execClerk(live), sync, live, hosts }));
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
for (const h of allowedHosts(server.address().port)) hosts.add(h);
const base = `http://127.0.0.1:${server.address().port}`;
const validate = specValidator(SPEC);
// one day: ground makes several GitHub calls per merged PR, and a week (~300 PRs) now outruns serve's 300 s command timeout
const since = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const QUERY = { explain: '?ref=semanticops.com%2338', ground: `?since=${since}` };

// node:http, not fetch: fetch gives up after 300 s without headers, and the first sync (snapshot, then the desk's GitHub reads)
// runs about that long, so the check failed or passed by seconds on any branch. The server's own command timeouts still bound it.
const send = (method, url, headers) => new Promise((ok, no) => {
  const q = request(url, { method, headers }, (res) => { let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => { try { ok({ status: res.statusCode, body: JSON.parse(t) }); } catch (e) { no(e); } }); });
  q.on('error', no); q.end();
});

let failed = 0;
const failures = [];
const check = async (method, r, headers = {}) => {
  const res = await send(method, base + r.path + (QUERY[r.operationId] ?? ''), headers);
  const body = res.body, errs = validate(r.operationId, res.status, body);
  const label = `${method} ${r.path}${QUERY[r.operationId] ?? ''}`.padEnd(48);
  if (res.status !== 200 || errs.length) { failed++; failures.push({ rateLimited: isRateLimited(JSON.stringify(body)) }); console.log(`✗ ${label} ${res.status} ${body.ok ? '' : JSON.stringify(body.errors)}\n    ${errs.join('\n    ')}`); }
  else console.log(`✓ ${label} 200`);
};
// one real sync first, so the snapshots exist
await check('POST', routes(SPEC).find((r) => r.operationId === 'syncNow'), { 'x-control-room': '1' });
const status = sync.status();
if (status.notes.some((n) => /\.json:/.test(n))) { failed++; failures.push({ rateLimited: isRateLimited(status.notes.join(' ')) }); console.log(`✗ the sync could not write a snapshot: ${status.notes.join('; ')}`); }
for (const r of routes(SPEC).filter((r) => r.method === 'GET')) await check('GET', r);
server.close();
const v = verdict(failures);
console.log(v === 'pass' ? '\nevery operation conforms to api/openapi.json'
  : v === 'skip' ? `\nSKIPPED: ${failed} operation(s) failed only on the GitHub installation rate limit (clerk#218); the change is untested here`
  : `\n${failed} operation(s) failed`);
process.exit(v === 'fail' ? 1 : 0);
