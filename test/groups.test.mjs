import test from 'node:test';
import assert from 'node:assert/strict';
import { groupsFrom } from '../lib/practice/groups.mjs';
import { roles, agents, authorisedBy, containers } from './groups.fixture.mjs';

test('a group lists the domains its charter holds (holds-domain), and none without one', () => {
  const [tpr, fx] = groupsFrom(roles, agents, authorisedBy, containers, [{ sourceId: '834b61fd', targetId: 'dom-sr' }]);
  assert.deepEqual(tpr.domains, ['dom-sr']);
  assert.deepEqual(fx.domains, []);
});

test('a group is in force only with a ratified charter decision and a delegates edge (clerk#137)', () => {
  const dec = (title, lifecycleState) => ({ instanceId: 'dec-' + lifecycleState, record: { lifecycleState, fieldValues: { title } } });
  const [tpr] = groupsFrom(roles, agents, authorisedBy, containers, [], [], []);
  assert.equal(tpr.inForce, false);
  const t = tpr.title;
  const only = (d, rel) => groupsFrom(roles, agents, authorisedBy, containers, [], rel, d)[0];
  assert.equal(only([dec(`Charter: ${t}`, 'ratified')], []).inForce, false, 'no delegates edge');
  assert.equal(only([dec(`Charter: ${t}`, 'proposed')], [{ sourceId: 'o', targetId: tpr.roleId }]).inForce, false, 'charter not ratified');
  const ok = only([dec(`Charter: ${t}`, 'ratified')], [{ sourceId: 'o', targetId: tpr.roleId }]);
  assert.deepEqual([ok.inForce, ok.delegated, ok.ratifyingDecision], [true, true, 'dec-ratified']);
});
