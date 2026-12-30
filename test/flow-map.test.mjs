import test from 'node:test';
import assert from 'node:assert/strict';
import { flowMap } from '../lib/practice/flow-map.mjs';

const NS = 'com.semanticops.handbook/', rel = (type, sourceId, targetId, notes) => ({ relationType: type.includes('/') ? type : NS + type, sourceId, targetId, ...(notes ? { notes } : {}) });
const entry = (instanceId, depth = 0, parentInstanceId = null) => ({ instanceId, depth, parentInstanceId });
const input = () => ({
  parts: ['stage', 'step', 'other', 'stray'].map((id) => ({ id, title: id, by: { id: 'a' }, at: 't' })),
  elements: [{ id: 'who', title: 'Owner' }, { id: 'unused', title: 'x' }],
  flows: [{ id: 'f2', title: 'two' }, { id: 'f1', title: 'one' }, { id: 'empty', title: 'no steps' }],
  comments: [{ id: 'c', comment_text: 'why?', by: { name: 'Someone' }, at: 't' }],
  containers: [
    { title: 'The development flow', entries: [entry('stage'), entry('step', 1, 'stage'), entry('other', 1, 'stage')] },
    { title: 'The journeys', entries: [entry('f1'), entry('f2')] },
    { title: 'Journey: one', identity: 'f1', entries: [entry('f1'), entry('other'), entry('step')] },
    { title: 'Journey: two', identity: 'f2', entries: [entry('f2'), entry('step')] },
  ],
  relations: [rel('flows-to', 'step', 'other', 'when ready'), rel('flows-to', 'step', 'stray'), rel('done-by', 'step', 'who'), rel('com.semanticops.comments/comments-on', 'c', 'step')],
});

test('flowMap: the outline is the zoom, arrows carry their condition, journeys keep their order', () => {
  const m = flowMap(input());
  assert.deepEqual(m.parts.map((p) => [p.id, p.depth, p.parent]), [['stage', 0, null], ['step', 1, 'stage'], ['other', 1, 'stage']]);
  assert.deepEqual(m.edges, [{ from: 'step', to: 'other', when: 'when ready' }]);
  assert.deepEqual(m.parts[1].who, ['who']);
  assert.deepEqual(m.elements.map((e) => e.id), ['who']);
  assert.deepEqual(m.flows.map((f) => [f.id, f.steps]), [['f1', ['other', 'step']], ['f2', ['step']]]);
  assert.deepEqual(m.comments, [{ part: 'step', text: 'why?', by: 'Someone', at: 't' }]);
  assert.deepEqual(m.unplaced, ['stray'], 'a step nobody placed is named, not dropped');
});

test('flowMap: no map container is an error, not an empty page', () => {
  assert.throws(() => flowMap({ ...input(), containers: [] }), /The development flow/);
});
