import test from 'node:test';
import assert from 'node:assert/strict';
import { placeFor, queryOf, placeText } from '../lib/practice/place.mjs';

const M = 'com.semanticops.method/', P = 'com.semanticops.programme/';
const rec = (instanceId, typeName, fieldValues) => ({ instanceId, record: { typeName, fieldValues } });
const rel = (t, sourceId, targetId) => ({ relationType: t, sourceId, targetId });
// problem p1 (suggestion) and its fork p1a (affirmed); persona and domain; remedy answers the fork; epic implements the remedy
const records = [rec('p1', 'problem', { problem_id: 'SP-1', title: 'Issues are filed ungrounded' }), rec('p1a', 'problem', { problem_id: 'SP-1', title: 'Issues are filed ungrounded' }),
  rec('p2', 'problem', { problem_id: 'SP-2', title: 'Nothing is answered' }), rec('p3', 'problem', { problem_id: 'SP-3', title: 'Set aside one' }),
  rec('pe', 'persona-in-domain', { title: 'Filer in Flow' }), rec('d1', 'domain', { title: 'Flow' }), rec('r1', 'remedy', { title: 'Place it' }),
  rec('e1', 'epic', { title: 'Story-first flow', issue_ref: ['clerk#197'] })];
const relations = [rel('derived-from', 'p1a', 'p1'), rel(`${M}held-by`, 'p1', 'pe'), rel(`${M}in-domain`, 'pe', 'd1'),
  rel(`${M}answers`, 'r1', 'p1a'), rel(`${M}implements`, 'e1', 'r1')];
const groups = [{ label: 'wg:flow', domains: ['d1'], repos: ['clerk'] }];
const base = { records, relations, groups, repo: 'clerk', layers: { 'SP-3': { layer: 'set-aside' } } };

test('walks a problem to persona, domain, group, remedy and epic across its copies', () => {
  const [h] = placeFor({ ...base, candidates: [{ instanceId: 'p1', score: 9 }] });
  assert.equal(h.problem.id, 'SP-1');
  assert.deepEqual([h.persona, h.domain, h.groups], ['Filer in Flow', 'Flow', ['wg:flow']]);
  assert.deepEqual(h.remedies, [{ id: 'r1', title: 'Place it' }]);
  assert.deepEqual(h.epics, [{ ref: 'clerk#197', title: 'Story-first flow' }]);
  assert.deepEqual(h.gaps, []);
});

test('a suggestion and its fork are one stop, and the order given is kept', () => {
  const homes = placeFor({ ...base, candidates: [{ instanceId: 'p2' }, { instanceId: 'p1a', stated: true }, { instanceId: 'p1' }] });
  assert.deepEqual(homes.map((h) => h.problem.id), ['SP-2', 'SP-1']);
  assert.equal(homes[1].problem.stated, true);
});

test('gaps are named, and a group in another repository does not hold it', () => {
  const [h] = placeFor({ ...base, repo: 'srs', candidates: [{ instanceId: 'p1' }, { instanceId: 'p2' }] });
  assert.deepEqual(h.groups, []);
  assert.match(h.gaps.join(), /central lane/);
  const [, none] = placeFor({ ...base, candidates: [{ instanceId: 'p1' }, { instanceId: 'p2' }] });
  assert.match(none.gaps.join('\n'), /no persona.*\n.*no remedy.*\n.*no epic/s);
});

test('a set-aside problem is never proposed, and limit holds', () => {
  assert.deepEqual(placeFor({ ...base, candidates: [{ instanceId: 'p3' }] }), []);
  assert.equal(placeFor({ ...base, limit: 1, candidates: [{ instanceId: 'p1' }, { instanceId: 'p2' }] }).length, 1);
});

test('queryOf drops the filing header, code and links', () => {
  const q = queryOf('Place issues', 'Answers: SP-1\nPart of clerk#1\n```\nsecretcode\n```\nSee https://x.test/y about routing');
  assert.match(q, /place/); assert.match(q, /routing/);
  assert.doesNotMatch(q, /secretcode|answers|https/);
});

test('placeText reads the proposal and says when nothing matches', () => {
  assert.match(placeText('clerk#1', placeFor({ ...base, candidates: [{ instanceId: 'p1', score: 2 }] })), /1\. SP-1 .*\n.*group: wg:flow/);
  assert.match(placeText('clerk#1', []), /no problem matches/);
});
