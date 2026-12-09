import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../lib/practice/agenda.mjs';
import { quorum, quorumText, ROLES, rolesFor } from '../lib/practice/roles.mjs';
import { groups, TPR as GROUP_MEMBERS } from './groups.fixture.mjs';
import { take, assertQuorum, summarise, actsInOrder, assertWork, parseWork } from '../lib/practice/session.mjs';
import { endSession, postComments } from '../lib/adapters/session.mjs';

const owner = { ...ROLES.owner, roleId: 'owner-role', logId: 'L' };
const grp = rolesFor(groups)['tpr-steward'];
const at = (...ids) => ids.map((id) => ({ id, name: id }));

test('quorum, SemanticOps: the Owner role must attend', () => {
  assert.equal(quorum(owner, at('owner-role')).met, true);
  const q = quorum(owner, at('someone'));
  assert.deepEqual([q.met, q.needs], [false, 'the Owner role']);
  assert.equal(quorumText(q), 'quorum: not met (needs the Owner role)');
});
test('quorum, group: two distinct members, one the reviewer', () => {
  const { steward, builder, reviewer } = GROUP_MEMBERS;
  assert.equal(quorum(grp, at(steward), groups).needs, 'two distinct group members and the reviewer agent');
  assert.equal(quorum(grp, at(steward, builder), groups).needs, 'the reviewer agent');
  assert.equal(quorum(grp, at(reviewer), groups).needs, 'two distinct group members');
  assert.equal(quorum(grp, at(steward, steward, 'x'), groups).met, false, 'duplicates and non-members do not count');
  assert.equal(quorum(grp, at(steward, reviewer), groups).met, true);
});

const it = { instanceId: 'abcdef123456', title: 'T' };
test('[e] and [h] produce considers; [r] produces ratifies', () => {
  const ch = [];
  take(ch, it, { edit: { field: 'why', text: 'x' } });
  take(ch, it, { edit: { field: 'why', text: 'y' } }); // several edits in one session are fine
  assert.deepEqual([ch.length, ch[0].action, ch[0].edits.length], [1, 'consider', 2]);
  take(ch, it, { hold: true, note: 'needs reviewer' });
  assert.match(summarise(ch, 'S'), /- Edited: T \[abcdef12\] \(why\)\n- Held: T \[abcdef12\]: needs reviewer/);
  take(ch, it, { action: 'ratify' });
  assert.deepEqual([ch[0].action, ch[0].held], ['ratify', false]);
  assert.throws(() => take([], it, { edit: { field: 'nope', text: 'x' } }), /unknown field/);
});
test('ratify and set aside are refused below quorum; consider-only sessions are valid', () => {
  const no = { met: false, needs: 'the Owner role' };
  assert.throws(() => assertQuorum([{ ...it, id: 'a', action: 'ratify' }], no), /quorum not met \(needs the Owner role\)/);
  assert.throws(() => assertQuorum([{ ...it, id: 'a', action: 'setaside' }], no), /quorum not met/);
  assertQuorum([{ ...it, id: 'a', action: 'consider', edits: [] }], no);
  const out = [];
  endSession({ role: owner, choices: [{ id: 'abcdef123', title: 'T', action: 'consider', edits: [] }], attendees: at('x'), quorum: no, dryRun: true, log: (m) => out.push(m) });
  assert.match(out[0], /Considered: T/);
  assert.throws(() => endSession({ role: owner, choices: [{ id: 'abcdef123', title: 'T', action: 'ratify' }], attendees: [], quorum: no, dryRun: true, log() {} }), /quorum/);
});
test('history counts earlier sessions that considered a decision', () => {
  const sessions = [{ instanceId: 's1', record: { fieldValues: { held_at: '2026-10-01T09:00:00Z' } } }, { instanceId: 's2', record: { fieldValues: { held_at: '2026-10-05T09:00:00Z' } } }];
  const rels = [{ sourceId: 's2', targetId: 'd' }, { sourceId: 's1', targetId: 'd' }, { sourceId: 's1', targetId: 'other' }];
  const dates = A.consideredIn('d', rels, sessions);
  assert.deepEqual(dates, ['2026-10-01', '2026-10-05']);
  assert.match(A.historyLine(dates), /Considered in 2 earlier sessions \(2026-10-01, 2026-10-05\)/);
  assert.match(A.historyLine([]), /Not yet considered/);
  const r = { instanceId: 'd', record: { fieldValues: { title: 'D' }, createdAt: '2026-10-01' } };
  assert.match(A.decisionScreen(r, dates).join('\n'), /History:\s+Considered in 2/);
});

import * as D from '../lib/practice/discussion.mjs';
const cm = (id, at, text = id, by = { kind: 'human', id: 'h', name: 'Owner' }) => ({ instanceId: id, record: { createdAt: at, createdBy: by, fieldValues: { comment_text: text } } });
const on = (s, t) => ({ sourceId: s, targetId: t });
test('comment threading: top-level by time, replies nested under their parent', () => {
  const cs = [cm('c2', '2026-10-03'), cm('c1', '2026-10-01', 'first\nmore'), cm('r1', '2026-10-04', 'reply', { kind: 'ai', id: 'agent:x', name: 'Analyst' }), cm('r2', '2026-10-05'), cm('other', '2026-10-02')];
  const rels = [on('c1', 'd'), on('c2', 'd'), on('r1', 'c1'), on('r2', 'r1'), on('other', 'zzz')];
  const th = D.thread('d', rels, cs);
  assert.deepEqual(th.map((t) => [t.comment.instanceId, t.depth]), [['c1', 0], ['r1', 1], ['r2', 2], ['c2', 0]]);
  const lines = D.discussionLines(th);
  assert.equal(lines[0], '  Discussion: 4 comments (latest 3; [v] for all)');
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^ {4} {2}Analyst 2026-10-04: reply$/); // reply indented once
  assert.equal(D.discussionLines(th, true).length, 5);
});
test('a comment produces considers in the session plan and a sourceRef', () => {
  const ch = [];
  take(ch, it, { comment: { text: 'see the meeting\nsecond line', cite: 'transcript', note: 'at 12:40' } });
  assert.equal(ch[0].action, 'consider');
  assert.match(summarise(ch, 'S'), /- Commented: T \[abcdef12\] \(1, with citation\)/);
  const out = [];
  endSession({ role: owner, choices: ch, attendees: at('x'), quorum: { met: false, needs: 'x' }, transcript: '/tmp/m.md', dryRun: true, log: (m) => out.push(m) });
  assert.match(out[0], /Transcript: m\.md[\s\S]*sourceRef \{"sourceType":"repository-document","sourceId":"<transcript>","sourceRole":"quoted-from","note":"at 12:40"\}; session considers it/);
  assert.throws(() => endSession({ role: owner, choices: ch, attendees: [], quorum: { met: true }, dryRun: true, log() {} }), /no transcript/);
});
test('citations build correct sourceRefs', () => {
  const id = '6470ec00-7380-4333-8a28-c1ed1f8bbb5a';
  assert.deepEqual(D.buildSourceRef(id), { sourceType: 'repository-document', sourceId: id, sourceRole: 'evidence' });
  assert.deepEqual(D.buildSourceRef('https://x.org/a', 'quoted-from'), { sourceType: 'external-document', sourceId: 'https://x.org/a', sourceRole: 'quoted-from' });
  assert.equal(D.buildSourceRef('transcript', undefined, { transcriptId: id }).sourceRole, 'quoted-from');
  assert.equal(D.buildSourceRef(undefined), null);
  assert.throws(() => D.buildSourceRef('transcript'), /no transcript/);
  assert.throws(() => D.buildSourceRef('nonsense'), /cite must be/);
});

test('a standalone comment plans no session and no considers; inside a session it still yields considers', () => {
  const ch = [];
  take(ch, it, { comment: { text: 'between sessions', cite: 'https://x.org/a' } });
  const out = [];
  postComments({ choices: ch, dryRun: true, log: (m) => out.push(m) });
  assert.match(out[0], /would create 1 comment \(no session\)/);
  assert.match(out[0], /"sourceType":"external-document"/);
  assert.doesNotMatch(out[0], /considers|attended|quorum|ONE session/);
  assert.throws(() => postComments({ choices: [{ ...ch[0], comments: [{ text: 'x', cite: 'transcript' }] }], dryRun: true, log() {} }), /no transcript/);
  const inSession = [];
  endSession({ role: owner, choices: ch, attendees: at('x'), quorum: { met: false, needs: 'x' }, dryRun: true, log: (m) => inSession.push(m) });
  assert.match(inSession[0], /ONE session record[\s\S]*session considers it/);
});

test('receiving a report: receives in the plan, no quorum, no considers; comment-only says so', () => {
  const ch = [];
  take(ch, { instanceId: 'rrrrrrrr1', title: 'WG report 2026-10-10' }, { report: true, comment: { text: 'why 3?' } });
  take(ch, { instanceId: 'rrrrrrrr1', title: 'WG report 2026-10-10' }, { action: 'receive', report: true });
  take(ch, { instanceId: 'comment:7', title: 'WG report 2026-10-11' }, { action: 'receive', report: true, commentOnly: true });
  assertQuorum(ch, { met: false, needs: 'x' }); // receiving never needs quorum
  assert.match(summarise(ch, 'S'), /- Received: WG report 2026-10-11 \(comment only\)/);
  assert.doesNotMatch(summarise(ch, 'S'), /Considered/);
  const out = [];
  endSession({ role: owner, choices: ch, attendees: at('x'), quorum: { met: false, needs: 'x' }, dryRun: true, log: (m) => out.push(m) });
  assert.match(out[0], /relation receives: session -> WG report 2026-10-10 \[rrrrrrrr\]/);
  assert.doesNotMatch(out[0], /comment:7\]|considers it/);
});

test('a proposal from an exercise plans derived-from plus considers; no quorum; summary names it', () => {
  const ch = [];
  const it = { instanceId: 'eeeeeeee1', title: 'Looking ahead', exercise: true };
  take(ch, it, { comment: { text: 'my input' } });
  take(ch, it, { edit: { field: 'thinking', text: 'more' } });
  take(ch, it, { proposal: { question: 'Should we X?', resolution: 'Yes' } });
  assert.throws(() => take(ch, it, { edit: { field: 'resolution', text: 'x' } }), /unknown field/);
  assertQuorum(ch, { met: false, needs: 'x' });
  assert.match(summarise(ch, 'S'), /- Exercise: Looking ahead: input given \/ edited \/ proposal drafted/);
  const out = [];
  endSession({ role: owner, choices: ch, attendees: at('x'), quorum: { met: false, needs: 'x' }, dryRun: true, log: (m) => out.push(m) });
  assert.match(out[0], /proposal: new proposed decision "Should we X\?" derived-from Looking ahead \[eeeeeeee\]; session considers the exercise/);
  assert.match(out[0], /comment on Looking ahead/);
});

test('framingWarnings: warn-only checks on a recorded decision (D4)', async () => {
  const { framingWarnings } = await import('../lib/practice/session.mjs');
  const ok = framingWarnings({ statement: 'We extend at the edge rather than change the core.', revisit_when: 'when another domain is walked', decision_kind: 'preference' });
  assert.deepEqual(ok, []);
  for (const bad of ['Decided on 2026-10-11 to do X.', 'We do X (see #548).', 'We do X per a6280447.', 'We do X per the-greenman/clerk#40.'])
    assert.equal(framingWarnings({ statement: bad, revisit_when: 'r', decision_kind: 'design' })[0]?.text.startsWith('not timeless'), true, bad);
  const none = framingWarnings({ statement: 'We do X.' });
  assert.deepEqual(none.map((w) => w.level), ['warn', 'info']);
});
test('each act keeps the time it was taken, its agenda position and what was seen (clerk#43)', () => {
  const ch = [];
  const a = { instanceId: 'aaaaaaaa1', title: 'A' }; const b = { instanceId: 'bbbbbbbb2', title: 'B' };
  take(ch, b, { comment: { text: 'x' }, act: { at: '2026-10-11T14:20:00.000Z', section: 'Ratify', position: 2, of: 5, seen: ['discussion'], updatedAt: '2026-10-10T09:00:00Z' } });
  take(ch, a, { action: 'ratify', act: { at: '2026-10-11T14:12:30.000Z', section: 'Ratify', position: 1, of: 5, seen: ['full record'] } });
  take(ch, a, { edit: { field: 'why', text: 'y' }, act: { at: '2026-10-11T15:40:00.000Z', section: 'Ratify', position: 1, of: 5, seen: [] } });
  const acts = actsInOrder(ch);
  assert.deepEqual(acts.map((x) => [x.at.slice(11, 16), x.kind, x.position]), [['14:12', 'ratify', 1], ['14:20', 'comment', 2], ['15:40', 'edit', 1]]);
  const s = summarise(ch, 'S');
  assert.match(s, /Acts in the order taken \(UTC\):\n- 14:12:30Z ratify: A \[aaaaaaaa\] \(Ratify 1 of 5, saw full record\)\n- 14:20:00Z comment: B \[bbbbbbbb\] \(Ratify 2 of 5, saw discussion, record updated 2026-10-10T09:00:00Z\)\n- 15:40:00Z edit/);
  assert.doesNotMatch(summarise([{ id: 'abcdef123', title: 'T', action: 'consider', edits: [] }], 'S'), /Acts in the order/);
});

test('a choice absent from the write copy is refused before any write (clerk#116)', async () => {
  const { missingItems, pendingWords } = await import('../lib/adapters/session.mjs');
  const here = new Set(['on-master']);
  const S = (args) => { if (!here.has(args[2])) throw new Error('E2UnknownEndpoint'); return {}; };
  const ch = [{ id: 'on-master', title: 'A', action: 'ratify', comments: [{ text: 'x', replyTo: 'gone-comment' }] }, { id: 'not-yet', title: 'B', action: 'ratify' }, { id: 'comment:7', title: 'C', commentOnly: true }];
  assert.deepEqual(missingItems(S, ch), ['gone-comment', 'not-yet']);
  assert.deepEqual(missingItems(S, [ch[0]].map((c) => ({ ...c, comments: [] }))), []);
});
test('the owner\'s comment text and edits are kept as words, so a mid-run failure can return them (clerk#116)', async () => {
  const { pendingWords } = await import('../lib/adapters/session.mjs');
  const ch = [{ id: 'a', title: 'A', action: 'other', text: 'new resolution', edits: [{ field: 'why', text: 'because' }], comments: [{ text: 'I disagree\nsecond line' }] }];
  const w = pendingWords(ch);
  assert.deepEqual(w.map((x) => [x.kind, x.text]), [['comment', 'I disagree\nsecond line'], ['edit', 'new resolution'], ['edit', 'because']]);
});

test('an escalation can be set aside: the pool resolves it, the plan carries sets-aside, and it needs quorum (clerk#132)', () => {
  const rec = (id, by) => ({ instanceId: id, record: { lifecycleState: 'proposed', createdBy: { id: by }, fieldValues: { title: id } } });
  const records = [rec('local111', 'human:o'), rec('escal222', 'agent:tpr-steward')];
  const log = (...ids) => ({ memberInstanceIds: ids.map((instanceId) => ({ instanceId })) });
  const own = A.ratifyItems(records, log('local111'));
  const pool = [...own, ...A.escalationItems(records, log('escal222'), log('local111'), ['agent:tpr-steward'])];
  assert.throws(() => A.pickOne(own, 'escal', 'proposed decision'), /no single proposed decision matches "escal"/);
  const e = A.pickOne(pool, 'escal');
  assert.equal(e.instanceId, 'escal222');
  assert.throws(() => A.pickOne(pool, 'zzz'), /no single decision on the agenda/);
  const choices = []; take(choices, { instanceId: e.instanceId, title: 'escal222' }, { action: 'setaside' });
  assert.match(summarise(choices, 'S'), /Set aside: escal222/);
  assert.throws(() => assertQuorum(choices, { met: false, needs: 'owner' }), /cannot ratify or set aside/);
});

test('a session refuses to close with a ratified decision that has neither work nor no-work (clerk#328)', () => {
  const ch = []; take(ch, { instanceId: 'dddddddd-0', title: 'D' }, { action: 'ratify' });
  const q = { met: true };
  assert.throws(() => endSession({ role: owner, choices: ch, attendees: at('owner-role'), quorum: q, repos: ['clerk'], dryRun: true, log: () => {} }), /no-work/);
  take(ch, { instanceId: 'dddddddd-0', title: 'D' }, { work: 'nowhere: x' });
  assert.throws(() => endSession({ role: owner, choices: ch, attendees: at('owner-role'), quorum: q, repos: ['clerk'], dryRun: true, log: () => {} }), /governed repo/);
  take(ch, { instanceId: 'dddddddd-0', title: 'D' }, { work: 'clerk: file it' });
  const out = []; endSession({ role: owner, choices: ch, attendees: at('owner-role'), quorum: q, repos: ['clerk'], dryRun: true, log: (m) => out.push(m) });
  assert.match(out.join('\n'), /work: clerk: file it/);
  take(ch, { instanceId: 'dddddddd-0', title: 'D' }, { noWork: true });
  assert.match(summarise(ch, 't'), /calls for no work/);
});

test('parseWork and assertWork (clerk#328)', () => {
  assert.deepEqual(parseWork('clerk: file it', ['clerk']), { repo: 'clerk', title: 'file it' });
  assertWork([{ id: 'x', title: 't', action: 'setaside' }, { id: 'y', title: 'u', action: 'consider' }], []); // only ratifying needs work
});
