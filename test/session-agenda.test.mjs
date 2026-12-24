import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaSections, agendaData, askLines, asksFromDesk, ACTS } from '../lib/practice/session-agenda.mjs';

const rec = (id, f = {}, extra = {}) => ({ instanceId: id, record: { fieldValues: { title: 'T ' + id, ...f }, lifecycleState: 'proposed', ...extra } });
const log = (...ids) => ({ memberInstanceIds: ids.map((instanceId) => ({ instanceId })) });
const steward = { kind: 'ai', id: 'agent:s' };
const ctx = {
  records: [rec('d1', { decision_statement: 'Do it', rationale: 'Because' }), rec('e1', { decision_question: 'Which?' }, { createdBy: steward }), rec('u1', {}, { createdBy: { kind: 'ai', id: 'agent:other' } })],
  mainLog: log('d1', 'x1'), parentLogs: [],
  groupLogs: [{ title: 'WG A', label: 'wg:a', members: [{ role: 'steward', actor: 'agent:s' }], log: log('e1', 'u1', 'r1') }],
  runReports: [{ group: 'WG A', label: 'wg:a', records: [rec('r1', { run_date: '2026-12-01', chose: 'Paused: 2 reports unacknowledged.\n1. Decisions for you: one\n4. Stuck or lost: none' }, { createdBy: steward }), rec('r0', { run_date: '2026-11-30' })] }],
  receivedIds: new Set(['r0']), exerciseRecs: [rec('x1', { thinking_reached: 'so far' }, { lifecycleState: 'open' })],
  derivedRels: [{ sourceId: 'd1', targetId: 'v1' }, { sourceId: 'p9', targetId: 'x1' }],
  commentRecs: [rec('c1', { comment_text: 'why?' }, { createdAt: '2026-12-02T00:00:00Z', createdBy: { kind: 'human', id: 'human:o' } })], commentRels: [{ sourceId: 'c1', targetId: 'd1' }],
  consideredRels: [], sessionRecs: [],
};

test('one agenda: the owner sees decisions, reports, exercises and escalations; another role sees no reports or escalations', () => {
  const owner = agendaSections(ctx, { isOwner: true });
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => [owner[n].key, owner[n].items.map((i) => i.instanceId)]), [['ratify', ['d1']], ['reports', ['r1']], ['exercises', ['x1']], ['decide', ['e1', 'u1']], ['merges', []]]);
  const other = agendaSections(ctx, { isOwner: false });
  assert.deepEqual([other[2].items.length, other[4].items.length], [0, 0]);
});

test('the agenda as data: each item says what it is, who it comes from, what it derives from, its discussion and its acts', () => {
  const data = agendaData(agendaSections(ctx, { isOwner: true }), ctx), item = (n) => data[n - 1].items[0];
  assert.deepEqual(data.map((s) => s.n), [1, 2, 3, 4, 5, 6]);
  const d = item(1);
  assert.deepEqual([d.kind, d.acts, d.fields.resolution, d.fields.why, d.derivedFrom], ['decision', ACTS.decision, 'Do it', 'Because', ['v1']]);
  assert.deepEqual(d.discussion.map((c) => [c.text, c.by.id, c.depth]), [['why?', 'human:o', 0]]);
  const r = item(2);
  assert.deepEqual([r.kind, r.group, r.cycle, r.paused, r.from.id, r.acts], ['report', 'WG A', '2026-12-01', true, 'agent:s', ['receive', 'comment']]);
  assert.deepEqual(r.sections, { decisions: ['one'], stuck: ['none'] });
  assert.deepEqual([item(3).kind, item(3).fields.thinking, item(3).fedInto, item(3).acts], ['exercise', 'so far', 1, ['edit', 'comment']]);
  assert.deepEqual([item(4).kind, item(4).group, item(4).from.id], ['escalation', 'WG A', 'agent:s']);
});

test('a comment-only report can be received but not commented on in the record', () => {
  const s = agendaSections({ ...ctx, runReports: [{ group: 'WG A', label: 'wg:a', records: [] }] }, { isOwner: true, reports: [{ id: 7, body: '<!-- wg-report cycle=2026-12-03 -->\nx', html_url: 'u7' }] });
  const it = agendaData(s, ctx)[1].items[0];
  assert.deepEqual([it.id, it.kind, it.acts, it.url], ['comment:7', 'report-comment', ['receive'], 'u7']);
});

test('asks that are not records: the owner\'s merges, ready or held, and the questions waiting on an answer, oldest first', () => {
  const pr = (number, mergeStateStatus, extra = {}) => ({ repo: 'r', number, title: 'PR ' + number, body: 'Decision asked: merge the mirror?', url: 'u' + number, headSha: 's' + number, isDraft: false, mergeStateStatus, labels: [{ name: 'gate:owner-merge' }], statusCheckRollup: [], ...extra });
  const questions = [{ repo: 'r', number: 9, title: 'Newer', url: 'q9', createdAt: '2026-12-01T00:00:00Z' }, { repo: 'r', number: 3, title: 'Older', url: 'q3', createdAt: '2026-11-01T00:00:00Z' }];
  const s = agendaSections(ctx, { isOwner: true, prs: [pr(1, 'CLEAN'), pr(2, 'BLOCKED'), pr(4, 'CLEAN', { isDraft: true, body: 'nothing asked' })], ownerMerge: 'gate:owner-merge', questions });
  assert.deepEqual([s[5].items.map((p) => p.number), s[5].held.map((p) => p.number), s[6].items.map((i) => i.number)], [[1], [2, 4], [3, 9]]);
  const data = agendaData(s, ctx);
  assert.deepEqual(data[4].items.map((i) => [i.id, i.kind, i.ready, i.heldBecause, i.asked, i.acts]), [
    ['r#1', 'merge', true, null, 'merge the mirror?', ['merge']],
    ['r#2', 'merge-held', false, 'blocked: a required check or review is missing', 'merge the mirror?', []],
    ['r#4', 'merge-held', false, 'still a draft', null, []]]);
  assert.deepEqual(data[5].items.map((i) => [i.id, i.kind, i.url, i.acts]), [['r#3', 'question', 'q3', []], ['r#9', 'question', 'q9', []]]);
  assert.deepEqual(askLines(s, '2026-12-11T00:00:00Z'), ['Your merges that cannot merge yet: 2', '  r#2 blocked: a required check or review is missing: PR 2', '  r#4 still a draft: PR 4',
    'Questions waiting on you (needs-input), oldest first: 2', '  r#3 (40 days): Older', '  r#9 (10 days): Newer']);
  assert.deepEqual(agendaSections(ctx, { isOwner: false, questions })[6].items, []); // questions and reports are the owner's
});

test('asks from the desk snapshot: only owner-merge PRs, in the shape the sections take', () => {
  const desk = { now: '2026-12-23T10:00:00Z', gates: { owner: 'gate:owner-merge', auto: 'gate:auto-merge' }, needsInput: [{ ref: 'r#3', title: 'Older', url: 'q3', createdAt: '2026-11-01T00:00:00Z' }],
    prs: [{ repo: 'r', number: 1, title: 'Mine', url: 'u1', draft: false, labels: ['gate:owner-merge'], mergeState: 'CLEAN', checks: 'green', body: 'Decision asked: go?', updatedAt: 'x' },
      { repo: 'r', number: 2, title: 'Held', url: 'u2', draft: false, labels: ['gate:owner-merge'], mergeState: 'DIRTY', checks: 'failing', body: '' },
      { repo: 'r', number: 5, title: 'Not mine', url: 'u5', draft: false, labels: ['gate:auto-merge'], mergeState: 'CLEAN', checks: 'green', body: '' }] };
  const asks = asksFromDesk(desk), data = agendaData(agendaSections(ctx, { isOwner: true, ownerMerge: desk.gates.owner, ...asks }), ctx);
  assert.equal(asks.at, desk.now);
  assert.deepEqual(data[4].items.map((i) => [i.id, i.kind, i.checks, i.heldBecause, i.asked]), [['r#1', 'merge', 'green', null, 'go?'], ['r#2', 'merge-held', 'failing', 'has merge conflicts', null]]);
  assert.deepEqual(data[5].items.map((i) => [i.id, i.createdAt]), [['r#3', '2026-11-01T00:00:00Z']]);
});
