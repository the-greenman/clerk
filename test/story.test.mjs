import test from 'node:test';
import assert from 'node:assert/strict';
import { vignetteFrom, conversationFrom, byConversation, byTopic, derivedFrom, slug, isVignette, topicsOf } from '../lib/practice/story.mjs';

const text = '  Is that not us?\n\nWhat is our holon?  \n';
test('the text is kept byte for byte', () => {
  const n = vignetteFrom({ title: 'The driver is us', date: '2026-10-25', text, topics: ['Flow', 'flow', 'Our Holon'] });
  assert.equal(n.sections.find((s) => s.name === 'narrative').content, text);
  assert.deepEqual(n.tags, ['narrative', 'vignette', 'topic:flow', 'topic:our-holon']);
  assert.equal(n.title, 'The driver is us (2026-10-25)');
  assert.ok(n.sections.some((s) => s.name === 'source'));
});
test('refuses empty words, a bad date, no title', () => {
  assert.throws(() => vignetteFrom({ title: 't', date: '2026-10-25', text: ' ' }));
  assert.throws(() => vignetteFrom({ title: 't', date: 'x', text: 'a' }));
  assert.throws(() => vignetteFrom({ title: '', date: '2026-10-25', text: 'a' }));
});
test('a conversation is an identity note tagged conversation and a dated container naming it', () => {
  const c = conversationFrom({ title: 'Flow', date: '2026-10-25', topics: ['flow'] });
  assert.deepEqual(c.identity.tags, ['conversation', 'topic:flow']);
  assert.equal(c.container('id1').title, '2026-10-25 · Flow');
  assert.equal(c.container('id1').identityInstanceId, 'id1');
});
test('byConversation keeps outline order and only vignettes', () => {
  const notes = new Map([['a', { tags: ['conversation'] }], ['b', { tags: ['vignette'], title: 'b' }], ['c', { tags: ['vignette'], title: 'c' }]]);
  assert.deepEqual(byConversation(['c', 'a', 'b'], notes).map((n) => n.title), ['c', 'b']);
});
test('byTopic filters by topic and sorts by date', () => {
  const mk = (title, tags) => ({ title, tags: ['vignette', ...tags] });
  const r = byTopic([mk('y (2026-10-26)', ['topic:flow']), mk('x (2026-10-25)', ['topic:flow']), mk('z (2026-10-25)', ['topic:other'])], 'Flow');
  assert.deepEqual(r.map((n) => n.title), ['x (2026-10-25)', 'y (2026-10-26)']);
});
test('derivedFrom takes derived-from and evidences into the vignette only', () => {
  const rels = [{ sourceId: 'p', targetId: 'v', relationType: 'com.semanticops.srs/derived-from' }, { sourceId: 'f', targetId: 'v', relationType: 'evidences' }, { sourceId: 'q', targetId: 'v', relationType: 'depends-on' }, { sourceId: 'v', targetId: 'p', relationType: 'derived-from' }];
  assert.deepEqual(derivedFrom(rels, 'v'), ['p', 'f']);
});
test('slug', () => assert.equal(slug(' Our  Holon! '), 'our-holon'));
test('isVignette and topicsOf read the tags', () => { assert.equal(isVignette({ tags: ['vignette'] }), true); assert.equal(isVignette({}), false); assert.deepEqual(topicsOf({ tags: ['vignette', 'topic:a'] }), ['a']); });
