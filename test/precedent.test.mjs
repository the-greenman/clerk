import test from 'node:test';
import assert from 'node:assert/strict';
import { covers, ancestors, boundaryOfLog, logIssues, logsOf, toLog, memberIds } from '../lib/practice/precedent.mjs';

// WG (bW) narrows SRS impl (bI) narrows SemanticOps (bS). Two sibling groups: TPR and AE.
const logs = [
  { id: 'L-central', title: 'central', members: ['dC', 'dMulti', 'dChild'], boundaryId: 'bS' },
  { id: 'L-tpr', title: 'TPR', members: ['dT', 'dMulti', 'a1'] },
  { id: 'L-ae', title: 'AE', members: ['dA', 'a2'] },
  { id: 'L-impl', title: 'impl', members: ['dI', 'a3'] },
];
const withinBoundary = [{ sourceId: 'a1', targetId: 'bW' }, { sourceId: 'a2', targetId: 'bE' }, { sourceId: 'a3', targetId: 'bI' }];
const narrows = [{ sourceId: 'bW', targetId: 'bI' }, { sourceId: 'bE', targetId: 'bI' }, { sourceId: 'bI', targetId: 'bS' }];
const base = { logs, withinBoundary, narrows, affirmed: new Set() };
const c = (groupLogId, cited, extra = {}) => covers({ ...base, groupLogId, cited, ...extra });

test('own log covers', () => assert.equal(c('L-tpr', 'dT').covered, true));
test('an ancestor boundary log covers', () => { const r = c('L-tpr', 'dI'); assert.equal(r.covered, true); assert.deepEqual(r.path, ['bW', 'bI']); });
test('the root log covers every group', () => assert.equal(c('L-ae', 'dC').covered, true));
test('never sideways', () => assert.equal(c('L-ae', 'dT').covered, false));
test('never from a child', () => assert.equal(c('L-impl', 'dT').covered, false));
test('in no log is not covered', () => assert.match(c('L-tpr', 'dNone').why, /no decision log/));
test('in several logs: covered if any passes', () => assert.equal(c('L-tpr', 'dMulti').covered, true));
test('external ids are not checked, not refused', () => { const r = c('L-tpr', 'RFC-56'); assert.equal(r.covered, true); assert.equal(r.checked, false); });
test('a typo is not covered', () => assert.equal(c('L-tpr', 'dTypo', { decisionIds: new Set(['dT']) }).covered, false));
test('provisional until every boundary on the path is affirmed', () => {
  assert.equal(c('L-tpr', 'dI').provisional, true);
  assert.equal(c('L-tpr', 'dI', { affirmed: new Set(['bW', 'bI']) }).provisional, false);
});
test('a group log with no boundary covers nothing', () => assert.match(c('L-central2', 'dC', { logs: [...logs, { id: 'L-central2', title: 'x', members: [] }] }).why, /not found|no boundary/));
test('ancestors is cycle-safe', () => assert.deepEqual(ancestors('x', [{ sourceId: 'x', targetId: 'y' }, { sourceId: 'y', targetId: 'x' }]), ['x', 'y']));
test('boundaryOfLog: none and ambiguous', () => {
  assert.equal(boundaryOfLog({ members: ['q'] }, []).issue, 'no boundary');
  assert.equal(boundaryOfLog({ members: ['q', 'r'] }, [{ sourceId: 'q', targetId: 'b1' }, { sourceId: 'r', targetId: 'b2' }]).issue, 'ambiguous boundary');
});
test('prefix ids resolve', () => assert.equal(logsOf('84830ba8', [{ id: 'l', title: 'l', members: ['84830ba8-1111'] }]).length, 1));
test('logIssues flags zero and several logs', () => {
  const k = logIssues(['dT', 'dMulti', 'dNone'], logs, withinBoundary).map((i) => `${i.id}:${i.kind}`);
  assert.ok(k.includes('dMulti:in several logs') && k.includes('dNone:in no log') && !k.some((x) => x.startsWith('dT:')));
});
test('toLog reads both member shapes', () => assert.deepEqual(toLog({ containerId: 'c', title: 't', memberInstanceIds: ['a', { instanceId: 'b', depth: 1 }] }).members, ['a', 'b']));
test('memberIds flattens strings and entries, and tolerates none', () => {
  assert.deepEqual(memberIds({ memberInstanceIds: ['a', { instanceId: 'b' }] }), ['a', 'b']);
  assert.deepEqual(memberIds({}), []);
});
