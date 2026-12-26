import test from 'node:test';
import assert from 'node:assert/strict';
import { stopOf, claimsIssue, questionVerdict, closeNote, VERDICTS } from '../lib/practice/questions.mjs';

const L = { ready: 'ready', lane: 'lane:unattended', parked: 'parked' };
const report = (text) => ({ by: 'the-greenman', at: '2026-11-11T00:00:00Z', body: `Run report\n- landed_as: nothing: needs owner - ${text}\n- friction: none\n<!-- actor: agent:tpr-builder -->` });
const v = (issue, comments, confirmed = []) => questionVerdict({ number: 7, body: '', labels: [], ...issue }, stopOf(comments), confirmed, L);

test('stopOf: the last run-report stop, past the stale-claim notice and later remarks; its question, actor and citations', () => {
  const s = stopOf([report('close #7 as done by #1624 (commit 6eaa69f)'), { body: 'Auto-reclaimed: add `needs-input` with the question instead.' }, { body: 'This question has waited 15 days.' }]);
  assert.deepEqual([s.by, s.saysDone, s.cites.numbers, s.cites.commits], ['agent:tpr-builder', true, [7, 1624], ['6eaa69f']]);
  assert.equal(stopOf([{ body: 'Auto-reclaimed: add `needs-input`.' }]), null);
  assert.equal(stopOf([{ body: 'Unattended worker: stopped. **Question for the owner:** (a) publish first, (b) move it out?' }]).question, '(a) publish first, (b) move it out?');
});

test('claimsIssue: a title, branch or closing keyword claims the issue; a body that only Refs it is partial', () => {
  assert.equal(claimsIssue({ title: 'refactor: smaller definitions (#731)' }, 731), true);
  assert.equal(claimsIssue({ title: 'claim refuses', headRef: 'fix/147-claim-group-room' }, 147), true);
  assert.equal(claimsIssue({ title: 'charter (clerk#130)', body: 'Refs #130' }, 130), false);
  assert.equal(claimsIssue({ title: 'nav', body: 'Refs #425 and closes #425' }, 425), true);
  assert.equal(claimsIssue({ title: 'one ordered list (#668)' }, 724), false);
});

test('questionVerdict: each mechanical verdict, in order of precedence', () => {
  const done = [report('close #7 as done by #9')];
  assert.equal(v({}, done, [{ ref: '#9', title: 't' }]).verdict, 'done');
  assert.match(v({}, done, [{ ref: '#9', title: 't' }]).why, /^#9 merged as this issue's work, and agent:tpr-builder/);
  assert.equal(v({}, done).verdict, 'said-done');
  assert.equal(v({ labels: ['parked'] }, [report('widen the scope or keep it?')]).verdict, 'parked');
  assert.equal(v({ labels: ['lane:unattended'], body: '**Lane: attended.**' }, [report('attended or unattended?')]).verdict, 'lane-mismatch');
  assert.equal(v({ labels: ['ready'] }, [report('option 1 or option 2?')]).verdict, 'question');
  assert.equal(v({ labels: ['ready'] }, [report('route to the RFC lane?')]).verdict, 'not-ready');
  assert.equal(v({ labels: ['ready'], body: '## Technical plan\n1. x' }, [report('route to the RFC lane?')]).verdict, 'no-question');
  assert.equal(v({}, []).verdict, 'no-question');
  assert.deepEqual(Object.keys(VERDICTS), ['done', 'said-done', 'parked', 'lane-mismatch', 'not-ready', 'no-question', 'question']);
  assert.match(closeNote(v({}, done, [{ ref: '#9', title: 't' }])), /^Closed by the clerk's question triage: #9 merged .* Reopen it if work remains\.$/);
});

import { ASK_KINDS, answerProblems, answerNote, escalationProblems, escalationFields, escalationNote } from '../lib/practice/questions.mjs';

const ask = { kind: 'meaning', question: 'Does a source document carry its content digest?', context: 'The sidecar schema has no checksum property.', matters: 'A reader cannot tell whether a file is the one a record was made from.',
  options: [{ action: 'Add contentChecksum to the sidecar.', leads_to: 'a schema change and a mirror sync.' }, { action: 'Stop the spec claiming it.', leads_to: 'a narrower spec edit; no digest.' }],
  recommend: 'Add contentChecksum to the sidecar.', statement: 'A source document carries its content digest in its sidecar.', rationale: 'Provenance needs it.', revisit_when: 'No reader uses the digest.' };

test('answer by rule: needs the rule, why it applies and the answer; the note names all three and how to object', () => {
  assert.deepEqual(answerProblems({ rule: 'ADR-045' }), ['why the rule applies to this issue is missing (--why)', 'the answer is missing (--answer)']);
  assert.deepEqual(answerProblems({ rule: 'r', why: 'w', answer: 'a' }), []);
  const note = answerNote({ rule: '43249f53', ruleTitle: 'One state mechanism', why: 'status restates lifecycle', answer: 'Upstream goes first.' }, 'needs-input');
  assert.match(note, /^\*\*Answered by rule, not by the owner\.\*\* Upstream goes first\.\n\n- Rule: 43249f53 \(One state mechanism\)\n- Why it applies here: status restates lifecycle\n- If the rule does not fit, put `needs-input` back/);
});

test('escalation: refused unless the owner can judge it from the ask itself', () => {
  assert.deepEqual(escalationProblems(ask), []);
  assert.ok(ASK_KINDS.includes('implementation'));
  assert.match(escalationProblems({ ...ask, kind: 'implementation' })[0], /not the owner's/);
  assert.deepEqual(escalationProblems({ ...ask, question: 'Which A1 option', options: [ask.options[0]], recommend: 'x' }),
    ['question must be one question, ending in a question mark', 'at least two options that could really be chosen', 'recommend must be the action of one of the options, word for word']);
  assert.deepEqual(escalationProblems({ ...ask, options: [ask.options[0], { action: 'add contentchecksum to the sidecar.', leads_to: '' }] }), ['option 2 needs an action and what it leads to', 'two options are the same']);
  assert.equal(escalationProblems({}).length, 8);
});

test('escalation: the proposed decision carries the question, where it came from, lettered options and the recommendation', () => {
  const f = escalationFields(ask, { ref: 'srs#1053', url: 'https://x/1053', title: 'checksum has nowhere to live' }, 'human:owner');
  assert.equal(f.title, 'Escalation: Does a source document carry its content digest?');
  assert.match(f.context, /Raised on srs#1053 "checksum has nowhere to live" \(https:\/\/x\/1053\), which waits on this answer\. Kind of question: meaning\.$/);
  assert.equal(f.alternatives_considered, 'A. Add contentChecksum to the sidecar. Leads to: a schema change and a mirror sync.\nB. Stop the spec claiming it. Leads to: a narrower spec edit; no digest.');
  assert.deepEqual([f.rationale, f.owner, f.status], ['Recommended: A. Provenance needs it.', 'human:owner', undefined]);
  assert.match(escalationNote('38b627c5-2bf3', ask), /^\*\*Asked of the owner as a proposed decision\*\* `38b627c5`: Does a source document/);
});

test('stopOf reads the stop form of routines/stops.md: the question alone, its options, and a change cited as repo#n', () => {
  const ask = stopOf([{ body: 'landed_as: nothing: needs owner\nKind: meaning\nQuestion: Does a source document carry its digest?\nContext: x\nOptions:\nA. Add it. Leads to: y\nB. Drop the claim. Leads to: z\nRecommendation: A' }]);
  assert.deepEqual([ask.question, ask.hasOptions, ask.saysDone], ['Does a source document carry its digest?', true, false]);
  const done = stopOf([{ body: 'landed_as: nothing: already done by srs-rust#1700 (merged). Checked master.' }]);
  assert.deepEqual([done.saysDone, done.cites.numbers], [true, [1700]]);
});
