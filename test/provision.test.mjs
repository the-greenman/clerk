// The provisioning planner: pure. Labels, epic, standing-job records, trigger bodies (clerk#139).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planProvision, triggerPrompt } from '../lib/practice/provision.mjs';
import { tprGroup, fxGroup } from './groups.fixture.mjs';

const none = { labels: {}, jobs: [] };

test('a group not in force is refused', () => {
  assert.throws(() => planProvision({ ...fxGroup, inForce: false }, none), /not in force/);
});
test('plans a label per governed repo, skipping repos that have it', () => {
  const p = planProvision(tprGroup, { labels: { srs: ['wg:third-party-ready'] }, jobs: [] });
  assert.deepEqual(p.labels.map((l) => l.repo), tprGroup.repos.filter((r) => r !== 'srs'));
  assert.ok(p.labels.every((l) => l.name === 'wg:third-party-ready'));
});
test('one standing-job record and one thin trigger body per seat that has a template and an agent', () => {
  const p = planProvision(tprGroup, none, { epic: 'semanticops.com#31' });
  assert.deepEqual(p.jobs.map((j) => j.seat).sort(), ['analyst', 'builder', 'reviewer', 'steward']);
  const steward = p.triggers.find((t) => t.seat === 'steward');
  assert.equal(steward.cron, '30 11 * * *');
  assert.equal(steward.actor, 'agent:tpr-steward');
  assert.match(steward.prompt, /routines\/wg-steward\.md in the-greenman\/clerk/);
  assert.equal(p.jobs.find((j) => j.seat === 'builder').fieldValues.brief_path, 'routines/wg-builder.md');
  assert.deepEqual(p.epic, { existing: 'semanticops.com#31' });
});
test('a seat with no template is noted, and a seat with no agent is skipped', () => {
  const p = planProvision(fxGroup, none, { createEpic: 'fixture' });
  assert.ok(p.notes.some((n) => /scribe/.test(n)));
  assert.equal(p.epic.repo, 'fixture');
  assert.deepEqual(p.jobs.map((j) => j.seat).sort(), ['builder', 'reviewer', 'steward']);
});
test('existing records are not rewritten, and carry their routine id into the trigger plan', () => {
  const jobs = [{ id: 'j1', title: 'Whatever', brief: 'routines/wg-builder.md', description: 'issues labelled wg:third-party-ready', routine_id: 'trig_x' }];
  const p = planProvision(tprGroup, { labels: {}, jobs }, { epic: 'a#1' });
  assert.ok(!p.jobs.some((j) => j.seat === 'builder'));
  const b = p.triggers.find((t) => t.seat === 'builder');
  assert.deepEqual([b.existing, b.jobId, b.routineId], [true, 'j1', 'trig_x']);
});
test('the epic options are alternatives, and a missing epic is noted', () => {
  assert.throws(() => planProvision(tprGroup, none, { epic: 'a#1', createEpic: 'srs' }), /alternatives/);
  assert.throws(() => planProvision(tprGroup, none, { epic: 'nope' }), /--epic/);
  assert.ok(planProvision(tprGroup, none).notes.some((n) => /no epic named/.test(n)));
});
test('the prompt names the actor, the brief and the in-force stop', () => {
  assert.match(triggerPrompt(tprGroup, 'reviewer', 'agent:x'), /SRS_ACTOR '\{"kind":"ai","id":"agent:x"[\s\S]*wg-reviewer\.md[\s\S]*not inForce/);
});
