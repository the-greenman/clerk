// The relation-row reader: an engine before srs-rust#1701 (sourceId/targetId) and one after it
// (sourceInstanceId/targetInstanceId, v0.1.0-build.705) must give the clerk the same rows (the-greenman/srs#1061).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPayload } from '../lib/adapters/srs-payload.mjs';
import { srs, readPayload as fromCli } from '../lib/adapters/cli.mjs';
import { call } from '../scripts/dream/lib.mjs';

const OLD = { relations: [
  { relationId: 'r1', relationType: 'contains', sourceId: 'a', sourceLabel: 'A', targetId: 'b', targetLabel: 'B' },
  { relationId: 'r2', relationType: 'derived-from', sourceId: 'b', sourceLabel: 'B', targetId: 'c', targetLabel: 'C' },
] };
const NEW = { relations: [
  { relationId: 'r1', relationType: 'contains', sourceInstanceId: 'a', sourceLabel: 'A', targetInstanceId: 'b', targetLabel: 'B' },
  { relationId: 'r2', relationType: 'derived-from', sourceInstanceId: 'b', sourceLabel: 'B', targetInstanceId: 'c', targetLabel: 'C' },
] };

test('readPayload: both spellings of a relation row give the same rows, in the clerk\'s shape', () => {
  assert.deepEqual(readPayload(NEW), readPayload(OLD));
  assert.deepEqual(readPayload(OLD), OLD, 'the old shape passes through unchanged');
  assert.deepEqual(readPayload(NEW).relations.map((r) => [r.sourceId, r.targetId]), [['a', 'b'], ['b', 'c']]);
  assert.deepEqual(Object.keys(readPayload(NEW).relations[0]).sort(), Object.keys(OLD.relations[0]).sort());
  assert.equal(fromCli, readPayload, 'cli.mjs hands out the same reader');
});

test('readPayload: a payload with no relation rows is returned as it is', () => {
  const full = { relation: { relationId: 'r1', sourceInstanceId: 'a', targetInstanceId: 'b' } }; // `relation get`: one full relation, not a summary
  for (const p of [full, { records: [] }, { relations: null }, undefined, null]) assert.equal(readPayload(p), p);
  assert.deepEqual(readPayload({ relations: [] }), { relations: [] });
});

test('srs() and the dream call(): the relation list of either engine reads the same', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-srs-'));
  const fake = (name, payload) => {
    const f = join(dir, name);
    writeFileSync(f, `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify({ ok: true, payload })}\nJSON\n`);
    chmodSync(f, 0o755);
    return f;
  };
  const before = fake('srs-before', OLD), after = fake('srs-after', NEW);
  assert.deepEqual(srs(after, dir, ['relation', 'list']), srs(before, dir, ['relation', 'list']));
  assert.deepEqual(srs(after, dir, ['relation', 'list']), OLD);
  assert.deepEqual(await call({ srs: after, repo: dir }, ['relation', 'list']), await call({ srs: before, repo: dir }, ['relation', 'list']));
  assert.deepEqual(await call({ srs: after, repo: dir }, ['relation', 'list']), OLD);
});
