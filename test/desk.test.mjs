import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaReports } from '../lib/practice/agenda.mjs';
import { deskBody as body0, heldBecause, postGuard, guardWarning } from '../lib/practice/desk.mjs';
const GATES = { auto: 'gate:auto-merge', owner: 'gate:owner-merge' }; // the programme's merge_gate bindings (test/workflow.fixture.json)
const deskBody = (input) => body0({ gates: GATES, ...input });

const NOW = '2026-10-15T08:00:00Z';
const report = (id, date) => ({ id, body: `<!-- wg-report cycle=${date} -->\nreport`, created_at: `${date}T11:30:00Z`, author_association: 'OWNER', html_url: `u${id}` });
const group = (title, pause) => ({ title, label: `wg:${title}`, pause, merged: 0, budget: 10, runReports: [], queue: { ready: [], inFlight: 0 } });
const needsYou = (body) => body.split('## Needs you')[1].split('## Threads')[0];
const unthreaded = (body) => body.split('### Unthreaded')[1].split('## Running fine')[0];

test('a paused group puts its unreceived reports first in Needs you', () => {
  const body = deskBody({ now: NOW, groups: [group('A', 'paused: 2 reports unacknowledged')], reportComments: [report(1, '2026-10-13'), report(2, '2026-10-14')],
    assigned: [{ repo: 'r', number: 1, title: 't', createdAt: '2026-10-01T00:00:00Z' }] });
  const rows = needsYou(body).split('\n').filter((l) => /^\| \d/.test(l));
  assert.match(rows[0], /^\| 1 \| \*\*WG reports unreceived:\*\* A \(cycles 10-13, 10-14\)/);
  assert.match(rows[0], /Group paused/);
  assert.match(rows[1], /assigned to you/);
});

test('a report with nothing new for the owner is a count under Running fine; one with news says what it brings (clerk#330)', () => {
  const c = (id, date, n, text) => ({ ...report(id, date), body: `<!-- wg-report cycle=${date} group=wg:A for-owner=${n} -->\nA: cycle\n1. Decisions for you: ${text}` });
  const quiet = deskBody({ now: NOW, groups: [group('A', 'ok')], reportComments: [c(1, '2026-10-13', 0, 'none new')] });
  assert.match(quiet, /## Needs you\n\nNothing needs you\./);
  assert.match(quiet.split('## Running fine')[1], /- 1 group report with nothing new for you: no receipt needed\./);
  // older than the comments the desk checks: its record is still not an unread report
  const days = ['09', '10', '11', '12', '13', '14', '15'], many = days.map((d, i) => c(i + 1, `2026-10-${d}`, 0, 'none new'));
  const recs = days.map((d) => ({ instanceId: `r${d}`, record: { fieldValues: { run_date: `2026-10-${d}`, chose: 'x' } } }));
  assert.match(deskBody({ now: NOW, groups: [{ ...group('A', 'ok'), runReports: recs }], reportComments: agendaReports(many) }), /Nothing needs you\./);
  const mixed = needsYou(deskBody({ now: NOW, groups: [group('A', 'ok')], reportComments: [c(1, '2026-10-13', 0, 'none new'), c(2, '2026-10-14', 1, 'may X replace Y?')] }));
  assert.match(mixed, /unreceived:\*\* A \(cycles 10-14\)/);
  assert.match(mixed, /1 unreceived; .* 10-14: may X replace Y\?/);
});

test('an assigned issue shows its age in days', () => {
  const body = deskBody({ now: NOW, assigned: [{ repo: 'srs-web', number: 563, title: 't', url: 'https://x/563', createdAt: '2026-10-05T07:00:00Z' }] });
  assert.match(needsYou(body), /\[srs-web#563\]\(https:\/\/x\/563\) \(10 days\)/);
});

test('an unlinked PR lands in Unthreaded; a PR reaching an epic does not', () => {
  const pr = (number, chain) => ({ repo: 'muDemocracy.org', number, title: `pr ${number}`, labels: [], chain, updatedAt: '2026-10-12T00:00:00Z' });
  const body = deskBody({ now: NOW, prs: [pr(339, []), pr(340, ['clerk#64', 'clerk#19'])], epics: [{ ref: 'clerk#19', refs: ['clerk#19'], title: 'Clerk process', rank: 1 }] });
  assert.match(unthreaded(body), /muDemocracy\.org#339 pr 339/);
  assert.doesNotMatch(unthreaded(body), /#340/);
  assert.match(body, /\| Clerk process \(clerk#19\) \| running \| 10-12 \| 1 PR in flight: muDemocracy\.org#340 \| agents \|/);
});

test('empty input: nothing needs you', () => {
  assert.match(deskBody({ now: NOW }), /## Needs you\n\nNothing needs you\./);
});

test('a report comment is listed under the group its second line names', () => {
  const c = { ...report(1, '2026-10-14'), body: '<!-- wg-report cycle=2026-10-14 -->\nB: cycle 2026-10-13 to 2026-10-14' };
  const rows = needsYou(deskBody({ now: NOW, groups: [group('A', 'ok'), group('B', 'paused: 2')], reportComments: [c] })).split('\n').filter((l) => /^\| \d/.test(l));
  assert.equal(rows.length, 1);
  assert.match(rows[0], /unreceived:\*\* B/);
});

test('a report comment is listed under the group its marker tags', () => {
  const c = { ...report(1, '2026-10-14'), body: '<!-- wg-report cycle=2026-10-14 group=wg:B -->\nreport' };
  const rows = needsYou(deskBody({ now: NOW, groups: [group('A', 'ok'), group('B', 'ok')], reportComments: [c] })).split('\n').filter((l) => /^\| \d/.test(l));
  assert.equal(rows.length, 1);
  assert.match(rows[0], /unreceived:\*\* B/);
});

test('a PR stating a decision is in Needs you; "Decision asked: none" asks nothing', () => {
  const pr = (number, body) => ({ repo: 'clerk', number, title: `pr ${number}`, body, labels: [], chain: [] });
  const body = deskBody({ now: NOW, prs: [pr(57, 'Decision asked: take D11 in the next session.\nmore'), pr(120, 'Decision asked: none to merge.')] });
  assert.match(needsYou(body), /Decision asked in clerk#57:\*\* pr 57 \| take D11 in the next session \|/);
  assert.doesNotMatch(needsYou(body), /#120/);
  assert.match(unthreaded(body), /clerk#57 pr 57 \| waiting on you/);
});

test('a group paused by another group\'s reports says so', () => {
  const body = deskBody({ now: NOW, reportIssue: { ref: 'semanticops.com#31' }, groups: [group('A', 'paused: 2 reports unacknowledged'), group('B', 'paused: 2 reports unacknowledged')],
    reportComments: [report(1, '2026-10-13'), report(2, '2026-10-14')] });
  assert.match(body, /\| B \| \*\*paused\*\* \| - \| Paused by the unreceived reports on semanticops\.com#31; receiving them un-pauses it \(Needs you\)/);
});

test('a PR belongs to the nearest epic up its chain', () => {
  const pr = { repo: 'clerk', number: 57, title: 'p', labels: [], chain: ['clerk#56', 'clerk#19', 'semanticops.com#33'] };
  const body = deskBody({ now: NOW, prs: [pr], epics: [{ ref: 'semanticops.com#33', title: 'Ledger', rank: 1 }, { ref: 'clerk#19', title: 'Committees', rank: 2 }] });
  assert.match(body, /\| Committees \(clerk#19\) \| running \|/);
  assert.match(body, /\| Ledger \(semanticops\.com#33\) \| idle \|/);
});

test('an assigned issue labelled status: in progress is claimed by someone, not listed as assigned to you', () => {
  const row = (number, labels) => ({ repo: 'r', number, title: 't', url: `https://x/${number}`, createdAt: '2026-10-05T07:00:00Z', labels });
  const body = needsYou(deskBody({ now: NOW, claimLabel: 'status: in progress', assigned: [row(1, [{ name: 'status: in progress' }]), row(2, ['bug'])] }));
  assert.match(body, /r#2/);
  assert.doesNotMatch(body, /r#1\b/);
  assert.doesNotMatch(needsYou(deskBody({ now: NOW, claimLabel: 'status: in progress', assigned: [row(1, ['status: in progress'])] })), /assigned to you/);
});

test('a proposed decision in no log is flagged; one in the owner log is to ratify', () => {
  const d = (id, title) => ({ instanceId: id, record: { lifecycleState: 'proposed', fieldValues: { title } } });
  const body = needsYou(deskBody({ now: NOW, decisions: [d('aaaaaaaa-1', 'Logged'), d('bbbbbbbb-1', 'Orphan')], ownerLog: { memberInstanceIds: [{ instanceId: 'aaaaaaaa-1' }] } }));
  assert.match(body, /1 proposed decision to ratify:\*\* Logged \[aaaaaaaa\]/);
  assert.match(body, /1 proposed decision in no log:\*\* Orphan \[bbbbbbbb\]/);
});

test('a parked issue that blocks ranked work asks to be re-grounded (clerk#113)', () => {
  const body = deskBody({ now: NOW, parkedBlockers: [{ repo: 'srs-rust', number: 1333, title: 't', url: 'https://x/1333', blocks: ['srs-web#593'] }] });
  assert.match(needsYou(body), /\*\*1 parked issue blocking ranked work:\*\* \[srs-rust#1333\]\(https:\/\/x\/1333\) \(blocks srs-web#593\)/);
  assert.match(needsYou(body), /Re-ground each/);
});

test('an owner-merge PR that asks nothing leaves Needs you and goes back to an agent (clerk#165)', () => {
  const pr = (number, body) => ({ repo: 'clerk', number, title: `pr ${number}`, body, labels: [{ name: 'gate:owner-merge' }], mergeStateStatus: 'CLEAN', chain: [] });
  const block = '```srs-decisions\n{"asks":[{"key":"A1","question":"Which way?","options":["A: a","Do nothing: b"]}]}\n```';
  const body = deskBody({ now: NOW, prs: [pr(1, 'plain body'), pr(2, 'Decision asked: pick one.'), pr(3, block)] });
  assert.match(needsYou(body), /Owner merge clerk#3:\*\* pr 3 \| Decision asked: Which way\?\. Then merge/);
  assert.doesNotMatch(needsYou(body), /clerk#1\b/);
  assert.match(needsYou(body), /Owner merge clerk#2/);
  assert.match(unthreaded(body), /clerk#1 pr 1 \| misclassified \|/);
});

const threads = (body) => body.split('## Threads')[1].split('### ')[0];
const epic19 = (more) => ({ ref: 'clerk#19', refs: ['clerk#19'], title: 'Clerk process', rank: 1, ...more });

test('an epic lists its open sequences with the next unblocked task, or says all are blocked (clerk#204)', () => {
  const body = deskBody({ now: NOW, epics: [epic19({ seqs: [
    { ref: 'clerk#197', title: 'Dogfood', url: 'u197', open: 6, next: { ref: 'clerk#204', title: 'desk shows work', url: 'u204' } },
    { ref: 'clerk#90', title: 'Stuck', url: 'u90', open: 2, next: null }] })] });
  const t = threads(body);
  assert.match(t, /\| Clerk process \(clerk#19\) \| running \|.*See its sequences below \| agents \|/);
  assert.match(t, /\| ↳ sequence \[clerk#197\]\(u197\) Dogfood \| running \| - \| next: \[clerk#204\]\(u204\) desk shows work \|/);
  assert.match(t, /\| ↳ sequence \[clerk#90\]\(u90\) Stuck \| waiting \| - \| 2 open, none free to take \(blocked, held or claimed\) \|/);
});

test('an epic with ready or claimed work and no PR is running, not idle (clerk#204)', () => {
  const t = threads(deskBody({ now: NOW, epics: [epic19({ work: { ready: 2, claimed: 1 } })] }));
  assert.match(t, /\| Clerk process .*\| running \|.*1 claimed; 2 ready \| agents \|/);
  assert.match(threads(deskBody({ now: NOW, epics: [epic19()] })), /\| idle \|.*No open work \| - \|/);
});

test('the central lane is a thread with its ready queue (clerk#204)', () => {
  const ready = [1, 2, 3, 4].map((n) => ({ repo: 'clerk', number: n, title: `t${n}` }));
  assert.match(threads(deskBody({ now: NOW, central: { lane: 'lane:unattended', ready } })),
    /\| Central lane \(`lane:unattended`, work no group holds\) \| running \| - \| 4 ready \(clerk#1, clerk#2, clerk#3, and 1 more\) \| unattended worker \|/);
  assert.match(threads(deskBody({ now: NOW, central: { lane: 'lane:unattended', ready: [] } })), /\| Central lane .*\| idle \| - \| Queue is empty \| - \|/);
});

test('a claimed issue with no PR is listed with who claimed it and for how long (clerk#204)', () => {
  const body = deskBody({ now: NOW, claims: [{ repo: 'clerk', number: 204, title: 'desk', url: 'u204', by: 'human:the-greenman', since: '2026-10-12T09:00:00Z' }] });
  assert.match(body.split('### Claimed, no PR yet')[1].split('### Unthreaded')[0], /\| \[clerk#204\]\(u204\) desk \| human:the-greenman \| 10-12 \| 2 \|/);
  assert.doesNotMatch(deskBody({ now: NOW }), /Claimed, no PR yet/);
});

test('an owner merge that asks nothing is named on its epic thread, and the Needs-you line is the real question', () => {
  const pr = (number, body) => ({ repo: 'clerk', number, title: `pr ${number}`, body, labels: [{ name: 'gate:owner-merge' }], mergeStateStatus: 'CLEAN', chain: ['clerk#19'] });
  const block = '```srs-decisions\n{"asks":[{"key":"A1","question":"Which way?"}]}\n```\nDecision asked: none to merge.';
  const body = deskBody({ now: NOW, prs: [pr(1, 'Closes clerk#12'), pr(2, block)], epics: [{ ref: 'clerk#19', refs: ['clerk#19'], title: 'Clerk process', rank: 1 }] });
  assert.match(needsYou(body), /Owner merge clerk#2:\*\* pr 2 \| Decision asked: Which way\?\. Then merge/);
  assert.match(body, /Clerk process.*\| waiting on you \|.*Answer or merge clerk#2 \(Needs you\); owner merge that asks nothing: clerk#1/);
  const alone = deskBody({ now: NOW, prs: [pr(1, 'Closes clerk#12')], epics: [{ ref: 'clerk#19', refs: ['clerk#19'], title: 'Clerk process', rank: 1 }] });
  assert.match(alone, /Clerk process.*\| misclassified \|.*Owner merge that asks nothing: clerk#1 .*\| agent \|/);
});

test('a non-owner PR with "**Decision asked:** **none**" or an empty line asks nothing', () => {
  const pr = (number, body) => ({ repo: 'clerk', number, title: `pr ${number}`, body, labels: [{ name: 'gate:auto-merge' }], chain: [] });
  const body = deskBody({ now: NOW, prs: [pr(1, '**Decision asked:** **none**'), pr(2, 'Decision asked:\nUnblocks: x')] });
  assert.doesNotMatch(needsYou(body), /Decision asked in/);
});

test('an owner merge that cites the decision it applies is on Needs you to review against it, not misclassified', () => {
  const pr = { repo: 'clerk', number: 5, title: 'pr 5', body: '```srs-decisions\n{"made":[{"class":"ruling","id":"e745e9b2aaaa","title":"reach"}]}\n```', labels: [{ name: 'gate:owner-merge' }], mergeStateStatus: 'CLEAN', chain: [] };
  const body = deskBody({ now: NOW, prs: [pr] });
  assert.match(needsYou(body), /Owner merge clerk#5:\*\* pr 5 \| Review it against e745e9b2, then merge/);
  assert.doesNotMatch(body, /misclassified/);
});

test('a red or conflicting PR is not "running": it names what holds it and goes to an agent (clerk#303)', () => {
  const pr = (number, label, extra) => ({ repo: 'srs-programme', number, title: `pr ${number}`, body: 'plain', labels: [{ name: label }], mergeStateStatus: 'CLEAN', statusCheckRollup: [], chain: [], ...extra });
  const failing = [{ conclusion: 'FAILURE' }];
  const body = deskBody({ now: NOW, gates: { auto: 'gate:auto-merge', owner: 'gate:owner-merge' }, prs: [
    pr(1, 'gate:auto-merge', {}),
    pr(2, 'gate:auto-merge', { statusCheckRollup: failing }),
    pr(3, 'gate:auto-merge', { mergeStateStatus: 'DIRTY' }),
    pr(4, 'gate:owner-merge', { mergeStateStatus: 'DIRTY' })] });
  const u = unthreaded(body);
  assert.match(u, /srs-programme#1 pr 1 \| running \| .* \| Auto-merges when green \|/);
  assert.match(u, /srs-programme#2 pr 2 \| stopped \| .* \| Stopped: checks 1 failing; fix the check, never weaken it \| agent \|/);
  assert.match(u, /srs-programme#3 pr 3 \| stopped \| .* \| Stopped: merge state dirty; rebase and resolve the conflict \| agent \|/);
  assert.match(u, /srs-programme#4 pr 4 \| stopped \| .*Stopped: merge state dirty/);
});

test('clerk#319: an unrouted proposal in a group log reaches the owner desk', () => {
  const d = { instanceId: 'cccccccc-1', record: { lifecycleState: 'proposed', createdBy: { id: 'claude-code' }, fieldValues: { title: 'Unrouted' } } };
  const g = { title: 'G', members: [{ role: 'steward', actor: 'agent:s' }], log: { memberInstanceIds: [{ instanceId: 'cccccccc-1' }] } };
  assert.match(needsYou(deskBody({ now: NOW, decisions: [d], ownerLog: { memberInstanceIds: [] }, groups: [g] })), /1 proposed decision to ratify:\*\* Unrouted \[cccccccc\]/);
});

test('a pause by unacknowledged reports does not hold an approved PR; an unreadable one does (decision 1f65883b)', () => {
  const pr = { mergeStateStatus: 'CLEAN' };
  assert.doesNotMatch(heldBecause(pr, { pause: 'paused: 2 reports unacknowledged', merged: 0, budget: 9 }), /paused/);
  assert.match(heldBecause(pr, { pause: 'paused: reports unreadable' }), /group paused/);
});

test('postGuard refuses a desk built from rate-limited or mostly failed reads', () => {
  assert.equal(postGuard({ attempted: 20, failed: 0, rateLimited: 0 }), null);
  assert.equal(postGuard({ attempted: 20, failed: 10, rateLimited: 0 }), null); // exactly half is not more than half
  assert.match(postGuard({ attempted: 20, failed: 11, rateLimited: 0 }), /11 of 20 reads failed/);
  assert.match(postGuard({ attempted: 20, failed: 1, rateLimited: 1 }), /rate limit/);
  assert.match(postGuard({ attempted: 9, failed: 9, rateLimited: 9 }), /rate limit/);
  assert.equal(postGuard(undefined), null);
});

test('guardWarning heads a dry-run desk with why it would not be posted', () => {
  assert.match(guardWarning('9 of 9 reads failed'), /^> \*\*Not posted, unreliable:\*\* 9 of 9 reads failed\./);
});

test('an ask beside its recorded check shows the decisions found and the one-act answer (clerk#179)', () => {
  const block = '```srs-decisions\n{"asks":[{"key":"A1","question":"Which way?","askChecked":[{"id":"e745e9b2-0000","verdict":"covers"},{"id":null,"verdict":"none"}]}]}\n```';
  const pr = { repo: 'clerk', number: 4, title: 'pr 4', url: 'u', body: block, labels: [{ name: 'gate:owner-merge' }], isDraft: false };
  const row = needsYou(deskBody({ now: NOW, prs: [pr] }));
  assert.match(row, /Already decided\? e745e9b2 \(covers\): answer "already decided: <id>"/);
  assert.doesNotMatch(row, /null/);
});
