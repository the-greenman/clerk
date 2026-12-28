import test from 'node:test';
import assert from 'node:assert/strict';
import { stopsByStage, renderStops, stopsDeskLines } from '../lib/practice/stops.mjs';
import { deskBody } from '../lib/practice/desk.mjs';

const STAGES = [{ id: 's4', label: '4. Shape the work' }, { id: 's5', label: '5. Allocate' }, { id: 's7', label: '7. Review and land' }];
const P = new Set(['p1', 'p2', 'p1b']); // p1b is the affirmed fork of p1: same label
const findings = [
  { id: 'a', title: 'A', date: '2026-10-28T10:00:00Z', lines: 4 }, { id: 'b', title: 'B', date: '2026-10-28T12:00:00Z', lines: 2 },
  { id: 'c', title: 'C', date: '2026-10-27T09:00:00Z', lines: 1 }, { id: 'd', title: 'D (no stage)', date: '2026-10-29T09:00:00Z', lines: 7 },
];
const ev = (from, to, toLabel = to) => ({ from, to, toLabel });
const evidences = [ev('a', 's7'), ev('a', 'p1', 'Stale PRs'), ev('a', 'p1b', 'Stale PRs'), ev('b', 's7'), ev('b', 'p2', 'Asks'), ev('c', 's5'), ev('c', 'p1', 'Stale PRs'), ev('d', 'p2', 'Asks'), ev('a', 'x', 'a research part')];
const r = stopsByStage({ stages: STAGES, findings, evidences, problems: P });

test('counts per stage, in the map order, with the most recent date', () => {
  assert.deepEqual(r.stages.map((s) => [s.label, s.count, s.latest]), [['4. Shape the work', 0, null], ['5. Allocate', 1, '2026-10-27T09:00:00Z'], ['7. Review and land', 2, '2026-10-28T12:00:00Z']]);
  assert.equal(r.total, 4);
});

test('causes are the problems evidenced, heaviest evidence first; a suggestion and its fork count once', () => {
  assert.deepEqual(r.stages[2].causes.map((c) => [c.label, c.lines, c.findings]), [['Stale PRs', 4, 1], ['Asks', 2, 1]]);
  assert.deepEqual(r.stages[1].causes.map((c) => [c.label, c.lines]), [['Stale PRs', 1]]);
  assert.ok(!r.stages[2].causes.some((c) => c.label === 'a research part'), 'only problems are causes');
});

test('a finding that names no stage is unplaced, not counted', () => {
  assert.deepEqual(r.unplaced, [{ id: 'd', title: 'D (no stage)', date: '2026-10-29T09:00:00Z' }]);
});

test('the text lists stages with stops and counts the quiet ones', () => {
  const t = renderStops(r);
  assert.match(t, /4 flow-stop findings: 3 placed at a stage, 1 unplaced/);
  assert.match(t, /7\. Review and land: 2 stops, latest 2026-10-28\n {2}- Stale PRs \(4 evidence lines, 1 finding\)/);
  assert.match(t, /1 stage with no stops/);
  assert.match(t, /unplaced: D \(no stage\) \(2026-10-29\)/);
});

test('the desk gets one Running fine line per stage with stops and the unplaced under Needs you', () => {
  assert.equal(stopsDeskLines(r).fine.length, 2);
  const body = deskBody({ now: '2026-10-30T08:00:00Z', gates: { auto: 'gate:auto-merge', owner: 'gate:owner-merge' }, stops: r });
  assert.match(body.split('## Needs you')[1].split('## Threads')[0], /1 flow-stop finding at no stage:\*\* D \(no stage\)/);
  assert.match(body.split('## Running fine')[1], /- Flow stops, 7\. Review and land: 2 \(latest 2026-10-28; most evidenced: Stale PRs\)/);
  assert.doesNotMatch(deskBody({ now: '2026-10-30T08:00:00Z', gates: { auto: 'a', owner: 'o' } }), /Flow stops/, 'no stops input, no lines');
});
