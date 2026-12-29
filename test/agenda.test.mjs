import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../lib/practice/agenda.mjs';
import { summarise, sessionTitle, heldAtIso, stamp } from '../lib/practice/session.mjs';
import { authorise, resolveContext, ROLES, rolesFor } from '../lib/practice/roles.mjs';
import { groups } from './groups.fixture.mjs';

const d = (id, state, by, title = id) => ({ instanceId: id, record: { lifecycleState: state, createdBy: { id: by }, createdAt: '2026-10-10T10:00:00Z', fieldValues: { title } } });
const log = (...ids) => ({ memberInstanceIds: ids.map((instanceId) => ({ instanceId })) });
const recs = [d('a', 'proposed', 'agent:orchestrator'), d('b', 'ratified', 'human:x'), d('c', 'proposed', 'agent:tpr-steward'),
  d('e', 'proposed', 'agent:tpr-steward'), d('f', 'proposed', 'agent:other')];

test('ratify: proposed and in the main log only', () => {
  assert.deepEqual(A.ratifyItems(recs, log('a', 'b', 'e')).map((r) => r.instanceId), ['a', 'e']);
});
test('decide: steward proposals in the group log, not yet in the main log', () => {
  assert.deepEqual(A.escalationItems(recs, log('a', 'c', 'e', 'f'), log('e'), ['agent:tpr-steward']).map((r) => r.instanceId), ['c']);
});
test('decide: any group\'s steward seat escalates, not only Third-party ready (clerk#138)', () => {
  const editor = { members: [{ actor: 'agent:editor-steward', role: 'steward' }, { actor: 'agent:editor-builder', role: 'builder' }] };
  const rs = [d('g', 'proposed', 'agent:editor-steward'), d('h', 'proposed', 'agent:editor-builder'), d('i', 'proposed', 'agent:tpr-steward')];
  assert.deepEqual(A.stewardsOf(editor), ['agent:editor-steward']);
  assert.deepEqual(A.escalationItems(rs, log('g', 'h', 'i'), log(), A.stewardsOf(editor)).map((r) => r.instanceId), ['g']);
  assert.deepEqual(A.escalationItems(rs, log('g'), log()).map((r) => r.instanceId), [], 'no stewards, no escalations');
});
const run = (id, date, chose) => ({ instanceId: id, record: { fieldValues: { title: 'Run ' + date, run_date: date, chose } } });
const mark = (id, date, body = 'x') => ({ id, body: `<!-- wg-report cycle=${date} -->\n${body}`, created_at: date + 'T11:30:00Z', html_url: 'u' + id });
const REPORT = ['1. Decisions for you: None', '2. Decided within mandate:', '- a (why: b)', '- c', '- d', '- e', '3. Done: 2 PRs', '4. Stuck or lost: none',
  '5. Budget: 2 of 10', '5b. Awaiting ratification: none', 'What we learned: reports are short'].join('\n');
test('reports: unreceived records paired with their comment by cycle date; comment-only fallback', () => {
  const rr = [run('r1', '2026-10-09', REPORT), run('r2', '2026-10-10', REPORT)];
  const cs = [mark(1, '2026-10-10'), mark(2, '2026-10-11'), mark(3, '2026-10-12'), { id: 4, body: 'chat' }];
  const out = A.reportItems(rr, new Set(['r1']), cs, new Set([3]), 'WG');
  assert.deepEqual(out.map((x) => [x.instanceId, x.cycle, x.commentOnly ?? false, x.comment?.id]), [['r2', '2026-10-10', false, 1], ['comment:2', '2026-10-11', true, 2]]);
  assert.equal(A.reportItems([], new Set(), [], new Set(), 'WG').length, 0);
});
test('report screen: sections trimmed, escalations point at section 3, pause shown', () => {
  const it = A.reportItems([run('r1', '2026-10-10', REPORT)], new Set(), [], new Set(), 'WG')[0];
  const out = A.reportScreen(it, { pause: 'paused: 2 reports unacknowledged', waiting: 2 }).join('\n');
  assert.match(out, /WG report 2026-10-10/);
  assert.match(out, /Decisions for you: 2 waiting \(see Decisions for this session\)/);
  assert.match(out, /Decided within mandate[\s\S]*- a \(why: b\)[\s\S]*\[o\]pen shows all/);
  assert.doesNotMatch(out, /- e/);
  assert.match(out, /Done:\n    2 PRs[\s\S]*Budget:\n    2 of 10[\s\S]*What we learned:\n    reports are short[\s\S]*PAUSED/);
  assert.doesNotMatch(out, /Awaiting/);
  assert.match(A.reportScreen(A.reportItems([], new Set(), [mark(2, '2026-10-11', REPORT)], new Set(), 'WG')[0]).join('\n'), /comment only/);
});
test('merge: clean owner-merge PRs, not drafts', () => {
  const p = (n, s, label = 'gate:owner-merge', isDraft = false) => ({ number: n, mergeStateStatus: s, isDraft, labels: [{ name: label }] });
  assert.deepEqual(A.mergeItems([p(1, 'CLEAN'), p(2, 'BEHIND'), p(3, 'CLEAN', 'gate:auto-merge'), p(4, 'CLEAN', 'gate:owner-merge', true)], 'gate:owner-merge').map((x) => x.number), [1]);
});
test('screens and status', () => {
  assert.match(A.prScreen({ title: 't', repo: 'srs', number: 5, body: 'x\nDecision asked: ship it?\ny', statusCheckRollup: [{ conclusion: 'SUCCESS' }] }).join('\n'), /Decision asked: ship it\?[\s\S]*all green/);
  assert.equal(A.statusLine('G', 'ok', '3', '10'), 'G: running, merged 3/10 this cycle');
  assert.match(A.statusLine('G', 'paused: 2 reports unacknowledged', '0', '10'), /PAUSED/);
    assert.match(summarise([{ id: 'abcdef123', title: 'T', action: 'setaside' }], 'Session X'), /Set aside: T \[abcdef12\]/);
});

const act = (kind, id) => JSON.stringify({ kind, id });
test('role authority: owner ok; an AI holding tpr-steward ok for that role; mismatches refused', () => {
  assert.equal(authorise('owner', act('human', 'human:the-greenman'), 'human:the-greenman'), ROLES.owner);
  assert.equal(authorise('tpr-steward', act('ai', 'agent:tpr-steward'), undefined, rolesFor(groups))['actor'], 'agent:tpr-steward');
  assert.throws(() => authorise('owner', act('ai', 'agent:tpr-steward'), 'human:the-greenman'), /agent:tpr-steward does not hold the role "owner"/);
  assert.throws(() => authorise('tpr-builder', act('ai', 'agent:tpr-steward'), undefined, rolesFor(groups)), /tpr-builder/);
  assert.throws(() => authorise('owner', undefined), /SRS_ACTOR/);
  assert.throws(() => authorise('chair', act('human', 'x')), /unknown role/);
});
test('role context resolves the Owner role and log by title', () => {
  const r = resolveContext(ROLES.owner, [{ instanceId: 'r1', record: { fieldValues: { title: 'Owner' } } }], [{ containerId: 'c1', title: 'SemanticOps decision log' }]);
  assert.deepEqual([r.roleId, r.logId], ['r1', 'c1']);
  assert.throws(() => resolveContext(ROLES.owner, [], []), /Owner/);
});
test('session title, held_at and summary', () => {
  const d = new Date('2026-10-10T14:30:45Z');
  assert.equal(stamp(d), '2026-10-10 14:30 UTC');
  assert.equal(heldAtIso(d), '2026-10-10T14:30:45Z');
  const t = sessionTitle(d, 'SemanticOps');
  assert.equal(t, 'Session 2026-10-10 14:30 UTC: SemanticOps');
  assert.equal(summarise([{ id: 'abcdef123', title: 'T', action: 'ratify' }], t, [{ id: 'r', name: 'Owner' }]),
    'Session 2026-10-10 14:30 UTC: SemanticOps\nAttendees: Owner\n- Ratified: T [abcdef12]');
});

test('a decision listed in a parent log is the parent context\'s to ratify', async () => {
  const { ratifyItems } = await import('../lib/practice/agenda.mjs');
  const rec = (id) => ({ instanceId: id, record: { lifecycleState: 'proposed', fieldValues: { title: id } } });
  const records = [rec('local'), rec('escalated')];
  const groupLog = { memberInstanceIds: [{ instanceId: 'local' }, { instanceId: 'escalated' }] };
  const ownerLog = { memberInstanceIds: [{ instanceId: 'escalated' }] };
  assert.deepEqual(ratifyItems(records, groupLog, [ownerLog]).map((r) => r.instanceId), ['local']);
  assert.deepEqual(ratifyItems(records, ownerLog).map((r) => r.instanceId), ['escalated']);
});

test('agenda shows progress per section and a tally of the session so far', () => {
  const items = [1, 2, 3, 4].map((i) => ({ instanceId: 'd' + i }));
  const lines = A.agendaLines({ ratify: items, reports: [], decide: [], merge: [], status: [], done: { 1: 2 }, tally: 'This session so far: 2 ratified' });
  assert.match(lines[1], /4   2 done · 2 left$/);
  assert.match(lines.at(-1), /This session so far: 2 ratified/);
  const all = A.agendaLines({ ratify: items, reports: [], decide: [], merge: [], status: [], done: { 1: 4 } });
  assert.match(all[1], /4 done · 0 left  ✓$/);
  const t = A.tallyLine([{ action: 'ratify', edits: [], comments: [] }, { action: 'setaside', edits: [], comments: [{}] }, { action: 'consider', held: true, edits: [{}], comments: [] }], { merge: 0 });
  assert.match(t, /1 ratified · 1 set aside · 1 held · 1 edited · 1 comment/);
  assert.match(A.tallyLine([{ action: 'receive', report: true }]), /1 report received/);
  assert.match(A.tallyLine([{ action: 'receive' }, { action: 'receive' }]), /2 reports received/);
  assert.equal(A.tallyLine([]), '');
  assert.match(A.choiceLine({ action: 'consider', held: true, note: 'for Mark', edits: [], comments: [] }), /This session: held \(for Mark\)/);
});

test('agenda follows a meeting: decisions since, reports, decisions for this session, merges', () => {
  const l = A.agendaLines({ ratify: [1], reports: [1, 2], exercises: [1], decide: [], merge: [], status: [], done: { 2: 1 } });
  assert.match(l[1], /1\. Decisions since the last session/);
  assert.match(l[2], /2\. Reports from working groups\s+2   1 done · 1 left$/);
  assert.match(l[3], /3\. Exercises: open discussions asking for input\s+1$/);
  assert.match(l[4], /4\. Decisions for this session/);
  assert.match(l[5], /5\. Merges/);
});

const ex = (id, state) => ({ instanceId: id, record: { lifecycleState: state, fieldValues: { title: id, thinking_reached: 't', unresolved_questions: 'q?' } } });
test('exercises: open ones listed in the role log; fed-into counts derived-from', () => {
  const rs = [ex('a'), ex('b', 'closed'), ex('c', 'abandoned'), ex('d'), ex('e', 'active')];
  assert.deepEqual(A.exerciseItems(rs, log('a', 'b', 'c', 'e')).map((r) => r.instanceId), ['a', 'e']);
  assert.equal(A.fedInto('a', [{ targetId: 'a' }, { targetId: 'a' }, { targetId: 'z' }]), 2);
  const out = A.exerciseScreen(ex('a'), [], [], 2).join('\n');
  assert.match(out, /Input asked for:\s+q\?[\s\S]*Fed into 2 proposals/);
  assert.match(A.reportScreen({ text: '', cycle: 'c', group: 'G' }, { exercises: 2 }).join('\n'), /Exercises open: 2 \(asking for input\)/);
});
test('queue: builder order, forecast fed vs dry', () => {
  const i = (n, labels, created_at) => ({ repo: 'srs', number: n, title: 't' + n, labels, created_at });
  const q = [i(1, [], '2026-01-01'), i(2, ['priority: P1'], '2026-02-01'), i(3, ['priority: P0'], '2026-03-01'), i(4, ['priority: P0'], '2026-01-05')];
  assert.deepEqual(A.orderQueue(q).map((x) => x.number), [4, 3, 2, 1]);
  assert.deepEqual(A.orderQueue(q, ['srs#1']).map((x) => x.number), [1, 4, 3, 2]);
  const lp = (st) => ({ instanceId: 'l', record: { lifecycleState: st, createdAt: 'x', fieldValues: { title: 'Local priorities: x', decision_statement: 'srs-rust#5 then the-greenman/srs#7' } } });
  assert.deepEqual(A.localPriorities([lp('ratified')]), ['srs-rust#5', 'srs#7']);
  assert.deepEqual(A.localPriorities([lp('proposed')]), []);
  assert.equal(A.forecast(25, 10), 'Queue fed for about 2 cycles.');
  assert.equal(A.forecast(3, 10), 'Queue running dry: 3 ready, budget 10. Needs feeding.');
  const n = A.nextLines({ ready: q, inFlight: 2, merged: 4, budget: 10 }).join('\n');
  assert.match(n, /Ready group issues: 4[\s\S]*budget left this cycle: 6 of 10[\s\S]*running dry: 4 ready/);
});

test('a run-report whose comment was received (+1) before the record landed stays received', () => {
  const run = { instanceId: 'r9', record: { fieldValues: { run_date: '2026-10-14T11:30:00Z' } } };
  const c = { id: 9, body: '<!-- wg-report cycle=2026-10-14 -->\nreport' };
  assert.equal(A.reportItems([run], new Set(), [c], new Set([9]), 'WG').length, 0);
  assert.equal(A.reportItems([run], new Set(), [c], new Set(), 'WG').length, 1);
});

test('a report marker may tag its group; the cycle reads the same either way', () => {
  const tagged = { body: '<!-- wg-report cycle=2026-10-14 group=wg:agent-editor -->\nreport' }, plain = { body: '<!-- wg-report cycle=2026-10-14 -->\nreport' };
  assert.equal(A.reportCycle(tagged), '2026-10-14');
  assert.equal(A.reportGroup(tagged), 'wg:agent-editor');
  assert.equal(A.reportCycle(plain), '2026-10-14');
  assert.equal(A.reportGroup(plain), undefined);
  const counted = (n) => ({ body: `<!-- wg-report cycle=2026-10-14 group=wg:a for-owner=${n} -->\nreport` });
  assert.deepEqual([A.reportGroup(counted(0)), A.forOwner(counted(0)), A.forOwner(counted(3)), A.forOwner(counted('none')), A.forOwner(tagged), A.forOwner(undefined)], ['wg:a', 0, 3, null, null, null]);
  assert.equal(A.isReport({ body: 'Re: wg-report cycle=2026-10-14 (u)' }), false);
  assert.equal(A.reportCycle({ body: '<!-- wg-report group=wg:a -->', created_at: '2026-10-14T11:30:00Z' }), '2026-10-14');
  const six = [1, 2, 3, 4, 5, 6].map((id) => ({ id, author_association: 'OWNER', ...counted(id < 3 ? 0 : 1) }));
  assert.deepEqual(A.agendaReports(six, 2).map((c) => c.id), [1, 2, 5, 6]);
  assert.deepEqual(A.sessionReportItems([{ group: 'A', label: 'wg:a', records: [] }], new Set(), A.agendaReports(six, 2), new Set()).map((x) => x.comment.id), [5, 6]);
});

// Stalled work (clerk#38): read-only, three kinds, N configurable.
test('stalled: stale claims, unmerged old branches and quiet epics are listed; fresh and merged ones are not', () => {
  const now = Date.parse('2026-10-17T12:00:00Z'), ago = (d) => new Date(now - d * 864e5).toISOString();
  const input = {
    claims: [{ ref: 'srs#1', updatedAt: ago(3) }, { ref: 'srs#2', updatedAt: ago(0.1) }],
    branches: [{ repo: 'srs-programme', name: 'pilot31-u8-steward', aheadBy: 4, lastCommitAt: ago(20) }, { repo: 'srs', name: 'merged', aheadBy: 0, lastCommitAt: ago(90) }, { repo: 'srs', name: 'fresh', aheadBy: 1, lastCommitAt: ago(2) }],
    epics: [{ ref: 'semanticops.com#27', activityAt: ago(30) }, { ref: 'clerk#19', activityAt: ago(1) }],
  };
  const out = A.stalledItems(input, now);
  assert.deepEqual(out.map((i) => [i.kind, i.ref]), [['claim', 'srs#1'], ['branch', 'srs-programme:pilot31-u8-steward'], ['epic', 'semanticops.com#27']]);
  assert.match(out[1].text, /unmerged \(4 commits\), last commit 20d ago/);
  assert.equal(A.stalledItems(input, now, { days: 60 }).filter((i) => i.kind !== 'claim').length, 0); // N is configurable
  assert.equal(A.stalledItems(input, now, { claimDays: 5 }).filter((i) => i.kind === 'claim').length, 0);
  assert.deepEqual(A.stalledItems({}, now), []);
});
test('stalled: the section prints in the agenda only when something is stalled', () => {
  const base = { ratify: [], reports: [], decide: [], merge: [], status: [] };
  assert.doesNotMatch(A.agendaLines(base).join('\n'), /Stalled/);
  const s = A.stalledItems({ claims: [{ ref: 'srs#1', updatedAt: '2026-10-01T00:00:00Z' }] }, Date.parse('2026-10-17T00:00:00Z'));
  assert.match(A.agendaLines({ ...base, stalled: s }).join('\n'), /Stalled[\s\S]*claim srs#1 in progress, no activity for 16d/);
});

test('clerk#319: a proposed decision in a group log by a non-steward is unrouted, and checked', () => {
  const g = { members: [{ role: 'steward', actor: 'agent:tpr-steward' }], log: log('c', 'f', 'g') };
  const rs = [...recs, d('g', 'proposed', 'claude-code')];
  assert.deepEqual(A.unroutedItems(rs, [g], log()).map((r) => r.instanceId), ['f', 'g'], 'c is the steward\'s escalation, not unrouted');
  assert.deepEqual(A.unroutedItems(rs, [g], log('g')).map((r) => r.instanceId), ['f'], 'in the owner log, it is routed');
  assert.deepEqual(A.unroutedItems(rs, [{ ...g, log: undefined }], log()), []);
  assert.equal(A.checkDecisions(rs, [], '2026-12-01T00:00:00Z', { groups: [g], mainLog: log() }).errors.length, 2);
  assert.deepEqual(A.checkDecisions(rs, [], '2026-12-01T00:00:00Z').errors, [], 'no routing given: nothing to check');
});

test('a session lists every group\'s unreceived reports; a tagged comment goes to its group, an untagged one to the first', () => {
  const rec = (id, date) => ({ instanceId: id, record: { fieldValues: { run_date: date, chose: 'x' } } });
  const groups = [{ group: 'WG A', label: 'wg:a', records: [rec('a1', '2026-12-01'), rec('a2', '2026-12-02')] }, { group: 'WG B', label: 'wg:b', records: [rec('b1', '2026-12-01')] }];
  const cs = [{ id: 1, body: '<!-- wg-report cycle=2026-12-01 group=wg:b -->' }, { id: 2, body: '<!-- wg-report cycle=2026-12-02 -->' }];
  const out = A.sessionReportItems(groups, new Set(['a1']), cs, new Set());
  assert.deepEqual(out.map((x) => [x.instanceId, x.group, x.comment?.id]), [['a2', 'WG A', 2], ['b1', 'WG B', 1]]);
  assert.equal(A.pickOne(out, 'b1', 'unreceived report').group, 'WG B');
  assert.throws(() => A.pickOne(out, 'a1', 'unreceived report'), /no single unreceived report/); // already received: not offered again
});
