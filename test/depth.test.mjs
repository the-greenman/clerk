import test from 'node:test';
import assert from 'node:assert/strict';
import { domainDepth, saidOn } from '../lib/practice/depth.mjs';

const M = 'com.semanticops.method/';
const rec = (id, type, title) => ({ id, type, f: { title } });
const rel = (s, type, t) => ({ s, type, t });

test('saidOn: the date in the title, else the day it was recorded', () => {
  assert.equal(saidOn('2026-11-22 words', '2026-12-01T00:00:00Z'), '2026-11-22');
  assert.equal(saidOn('words', '2026-12-01T00:00:00Z'), '2026-12-01');
  assert.equal(saidOn('words', undefined), null);
});

test('domainDepth: words reach a domain through its problems and directly; copies merge by title; recurrence needs two days', () => {
  const rows = domainDepth({
    records: [rec('d1', 'domain', 'Decide'), rec('d1s', 'domain', 'Decide'), rec('d2', 'domain', 'Quiet'), rec('w', 'persona-in-domain', 'Owner in Decide'),
      rec('p', 'problem', 'Asked twice'), rec('ps', 'problem', 'Asked twice'), rec('q', 'problem', 'Once')],
    relations: [rel('w', `${M}in-domain`, 'd1'), rel('p', `${M}held-by`, 'w'), rel('ps', `${M}held-by`, 'w'), rel('q', `${M}held-by`, 'w'),
      rel('p', 'derived-from', 'v1'), rel('v2', 'evidences', 'ps'), rel('v3', 'evidences', 'q'), rel('v4', 'evidences', 'd1s'), rel('v5', 'evidences', 'd1'), rel('r', `${M}answers`, 'p')],
    vignettes: [{ id: 'v1', day: '2026-11-01' }, { id: 'v2', day: '2026-11-02' }, { id: 'v3', day: '2026-11-02' }, { id: 'v4', day: '2026-11-05' }, { id: 'v5', day: null }],
  });
  const [decide, quiet] = rows;
  assert.deepEqual([decide.domain, decide.days, decide.vignettes, decide.said_of_domain, decide.problems, decide.last, decide.answers], ['Decide', 3, 4, 1, 2, '2026-11-05', 1]);
  assert.deepEqual(decide.recurring, ['Asked twice']);
  assert.deepEqual([quiet.domain, quiet.days, quiet.last], ['Quiet', 0, null]);
});

test('domainDepth: a snapshot from before vignettes were in it still answers, with no days', () => {
  assert.equal(domainDepth({ records: [rec('d', 'domain', 'D')], relations: [] })[0].days, 0);
});
