// The handbook carries a copy of packages/programme under handbook/packages/methodology (clerk#212): a direct
// packageRef is refused by the pinned srs build, so the copy is the only way for now. Nothing else keeps it honest,
// so this compares every definition's id and version and fails when they part.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KINDS = ['compositions', 'fields', 'lifecycles', 'relation-types', 'types', 'views', 'vocabularies'];

/** Every definition under a package directory as Map<id, {file, version}>. */
export function definitions(dir) {
  const out = new Map();
  for (const kind of KINDS) {
    const d = path.join(dir, kind);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((n) => n.endsWith('.json'))) {
      const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
      out.set(j.id, { file: `${kind}/${f}`, version: j.version });
    }
  }
  return out;
}

/** Differences between the source package and its copy, as readable lines (empty when in step). */
export function drift(source, copy) {
  const out = [];
  for (const [id, s] of source) {
    const c = copy.get(id);
    if (!c) out.push(`${s.file} (${id}) is missing from the copy`);
    else if (c.version !== s.version) out.push(`${s.file} (${id}) is version ${s.version} in packages/programme, ${c.version} in the copy`);
  }
  for (const [id, c] of copy) if (!source.has(id)) out.push(`${c.file} (${id}) is in the copy but not in packages/programme`);
  return out;
}

test('handbook/packages/methodology holds the same definitions and versions as packages/programme', () => {
  const lines = drift(definitions(path.join(ROOT, 'packages/programme')), definitions(path.join(ROOT, 'handbook/packages/methodology')));
  assert.deepEqual(lines, [], `the handbook's methodology copy has drifted:\n${lines.join('\n')}\nRefresh it: from handbook/, run \`srs package upgrade\` against ../packages/programme, then commit.`);
});

test('drift names a version bump, a missing definition and an extra one', () => {
  const src = new Map([['a', { file: 'types/a.json', version: 2 }], ['b', { file: 'fields/b.json', version: 1 }]]);
  const copy = new Map([['a', { file: 'types/a.json', version: 1 }], ['z', { file: 'fields/z.json', version: 1 }]]);
  const lines = drift(src, copy);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /version 2 in packages\/programme, 1 in the copy/);
  assert.match(lines[1], /missing from the copy/);
  assert.match(lines[2], /not in packages\/programme/);
  assert.deepEqual(drift(src, src), []);
});
