import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaSections, agendaData, ACTS } from '../lib/practice/session-agenda.mjs';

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
  assert.deepEqual(data.map((s) => s.n), [1, 2, 3, 4, 5]);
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
