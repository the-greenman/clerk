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
