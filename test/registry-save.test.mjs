// The save pass against real git and a local bare remote, with a fake forge and srs, and no programme anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveEntry, savePass, changedPaths, checksHold } from '../lib/adapters/registry-save.mjs';

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const LONG_AGO = new Date('2020-01-01T00:00:00Z');

function configure(dir) { for (const [k, v] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v); }

// A bare remote with one commit on main, and a clone sitting on the given branch.
function fixture({ branch = 'served' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'clerk-save-'));
  const bare = join(root, 'o.git'), seed = join(root, 'seed'), clone = join(root, 'clone');
  git(root, 'init', '-q', '--bare', '-b', 'main', bare);
  git(root, 'clone', '-q', bare, seed);
  configure(seed);
  git(seed, 'checkout', '-q', '-b', 'main');
  writeFileSync(join(seed, 'a.json'), '1\n');
  git(seed, 'add', '-A'); git(seed, 'commit', '-q', '-m', 'first'); git(seed, 'push', '-q', '-u', 'origin', 'main');
  git(root, 'clone', '-q', bare, clone);
  configure(clone);
  if (branch !== 'main') git(clone, 'checkout', '-q', '-b', branch, 'origin/main');
  return { bare, seed, clone, entry: { kind: 'repository', id: 'r1', locator: { mode: 'local', path: clone } } };
}

// A write that landed a while ago, past the quiet window.
function write(clone, file = 'new.json', body = '2\n') { writeFileSync(join(clone, file), body); utimesSync(join(clone, file), LONG_AGO, LONG_AGO); }

// Real git; srs and the forge answered here. prs is what the forge has open.
function runner({ validate = { ok: true, payload: { summary: { errors: 0 } } }, prs = [] } = {}) {
  const calls = [];
  const run = async (cmd, args, { cwd } = {}) => {
    if (cmd === 'git') return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    calls.push(['srs', ...args]);
    return JSON.stringify(validate);
  };
  const forge = {
    findOpen: (a) => { calls.push(['findOpen', a]); return prs[0] ?? null; },
    create: (a) => { calls.push(['create', a]); const pr = { url: 'https://x/pull/1', number: 1 }; prs.push(pr); return pr; },
    merge: (a) => { calls.push(['merge', a]); },
  };
  return { run, forge, calls };
}
const opts = (r, extra = {}) => ({ label: 'a-label', host: 'box', run: r.run, forge: r.forge, ...extra });
const named = (r, name) => r.calls.filter((c) => c[0] === name);

test('changedPaths reads porcelain -z, spaces included', () => {
  assert.deepEqual(changedPaths('?? a b.json\0 M c.json\0'), ['a b.json', 'c.json']);
  assert.deepEqual(changedPaths(''), []);
  assert.deepEqual(changedPaths('R  new.json\0old.json\0?? x.json\0'), ['new.json', 'x.json']);
});

test('a clean pass commits, pushes the machine branch and opens a self-merging PR', async () => {
  const f = fixture(), r = runner();
  write(f.clone);
  const res = await saveEntry(f.entry, opts(r));
  assert.equal(res.held, null);
  assert.equal(res.pr, 'https://x/pull/1');
  assert.equal(res.pending, 1);
  assert.equal(res.uncommitted, 0);
  assert.match(git(f.bare, 'show', 'writes/box:new.json'), /2/);
  assert.equal(git(f.bare, 'rev-parse', 'main'), git(f.seed, 'rev-parse', 'HEAD'), 'main itself is never pushed');
  const [[, create]] = named(r, 'create');
  assert.deepEqual([create.label, create.base, create.head, create.remote], ['a-label', 'main', 'writes/box', f.bare]);
  assert.equal(named(r, 'merge')[0][1].pr.number, 1);
});

test('a second pass reuses the open PR', async () => {
  const f = fixture(), r = runner();
  write(f.clone);
  await saveEntry(f.entry, opts(r));
  write(f.clone, 'more.json');
  const res = await saveEntry(f.entry, opts(r));
  assert.equal(res.pr, 'https://x/pull/1');
  assert.equal(named(r, 'create').length, 1);
  assert.equal(named(r, 'merge').length, 2, 'each pass asks again');
  assert.equal(res.pending, 2);
});

test('an unprotected base waits for the checks (clerk#299)', () => {
  const ok = { name: 'ci', status: 'completed', conclusion: 'success' }, red = { ...ok, conclusion: 'failure' }, on = { name: 'ci', status: 'in_progress', conclusion: null };
  const hold = (runs, more = {}) => checksHold({ runs, baseChecked: true, fresh: false, ...more });
  assert.equal(hold([ok, { ...ok, conclusion: 'skipped' }]), null);
  assert.match(hold([ok, red]), /checks failed: ci/);
  assert.match(hold([{ ...ok, conclusion: 'cancelled' }]), /failed/);
  assert.match(hold([ok, on]), /still running: ci/);
  assert.match(hold([ok], { fresh: true }), /not reported/, 'a head just pushed may list only some of its checks');
  assert.equal(hold([], { fresh: true, baseChecked: false }), null, 'a repository with no checks merges at once');
});

test('a held merge is a hold, and only a head an earlier pass pushed is not fresh', async () => {
  const f = fixture(), r = runner();
  r.forge.merge = (a) => { r.calls.push(['merge', a]); throw new Error('checks failed: ci'); };
  write(f.clone);
  const first = await saveEntry(f.entry, opts(r)), second = await saveEntry(f.entry, opts(r));
  assert.deepEqual([first.held, first.pending, second.pending], ['checks failed: ci', 1, 1], 'the write stays served');
  const merges = named(r, 'merge').map((c) => c[1]);
  assert.deepEqual(merges.map((m) => m.fresh), [true, false]);
  assert.equal(merges[0].sha, git(f.bare, 'rev-parse', 'writes/box').trim());
});

test('red validation holds, and the write stays in place uncommitted', async () => {
  const f = fixture(), r = runner({ validate: { ok: true, payload: { summary: { errors: 3 } } } });
  write(f.clone);
  const res = await saveEntry(f.entry, opts(r));
  assert.match(res.held, /validation/);
  assert.equal(res.uncommitted, 1);
  assert.equal(res.pending, 0);
  assert.ok(existsSync(join(f.clone, 'new.json')));
  assert.equal(named(r, 'create').length + named(r, 'findOpen').length, 0);
});

test('a validator that cannot read the corpus holds too', async () => {
  const f = fixture(), r = runner({ validate: { ok: false, diagnostics: ['too new'] } });
  write(f.clone);
  assert.match((await saveEntry(f.entry, opts(r))).held, /too new/);
});

test('a rebase conflict aborts, holds, and keeps the write committed locally', async () => {
  const f = fixture(), r = runner();
  writeFileSync(join(f.seed, 'new.json'), 'theirs\n');
  git(f.seed, 'add', '-A'); git(f.seed, 'commit', '-q', '-m', 'theirs'); git(f.seed, 'push', '-q', 'origin', 'main');
  write(f.clone, 'new.json', 'mine\n');
  const res = await saveEntry(f.entry, opts(r));
  assert.match(res.held, /rebase/);
  assert.match(res.held, /on new\.json:/, 'the hold names the conflicting file (clerk#345)');
  assert.equal(readFileSync(join(f.clone, 'new.json'), 'utf8'), 'mine\n');
  assert.equal(git(f.clone, 'rev-parse', '--abbrev-ref', 'HEAD'), 'served', 'not left mid-rebase');
  assert.equal(res.pending, 1);
  assert.equal(res.behind, 1);
  assert.equal(named(r, 'create').length + named(r, 'findOpen').length, 0);
});

test('a file changed within the quiet window is left alone', async () => {
  const f = fixture(), r = runner();
  writeFileSync(join(f.clone, 'new.json'), '2\n');
  const res = await saveEntry(f.entry, opts(r));
  assert.match(res.held, /arriving/);
  assert.equal(res.uncommitted, 1);
  assert.equal(res.pending, 0);
});

test('a clone on any other branch is refused and untouched', async () => {
  const f = fixture({ branch: 'someones-work' }), r = runner();
  write(f.clone);
  const res = await saveEntry(f.entry, opts(r));
  assert.match(res.held, /someones-work/);
  assert.equal(res.uncommitted, 1);
  assert.equal(git(f.clone, 'log', '--oneline').split('\n').length, 1);
});

test('once merged, the next pass lands served back on main with nothing pending', async () => {
  const f = fixture(), r = runner();
  write(f.clone);
  await saveEntry(f.entry, opts(r));
  git(f.seed, 'fetch', '-q', 'origin');
  git(f.seed, 'merge', '-q', '--no-ff', '-m', 'merge pr', 'origin/writes/box');
  git(f.seed, 'push', '-q', 'origin', 'main');
  r.calls.length = 0;
  const res = await saveEntry(f.entry, opts(r));
  assert.equal(res.pending, 0);
  assert.equal(res.behind, 0);
  assert.equal(res.pr, null);
  assert.equal(named(r, 'create').length + named(r, 'findOpen').length, 0);
  assert.equal(git(f.clone, 'rev-parse', 'HEAD'), git(f.seed, 'rev-parse', 'HEAD'));
});

test('a read-only entry only fast-forwards', async () => {
  const f = fixture({ branch: 'main' }), r = runner();
  writeFileSync(join(f.seed, 'b.json'), '3\n');
  git(f.seed, 'add', '-A'); git(f.seed, 'commit', '-q', '-m', 'second'); git(f.seed, 'push', '-q', 'origin', 'main');
  const res = await saveEntry({ ...f.entry, readOnly: true }, opts(r));
  assert.equal(res.held, null);
  assert.equal(res.behind, 0);
  assert.equal(git(f.clone, 'rev-parse', 'HEAD'), git(f.seed, 'rev-parse', 'HEAD'));
  assert.deepEqual(r.calls, []);
});

test('a running pass holds a second one, and a stale lock is taken over', async () => {
  const f = fixture(), r = runner();
  const lock = join(f.clone, '.git', 'registry-save.lock');
  mkdirSync(lock);
  assert.match((await saveEntry(f.entry, opts(r))).held, /another save pass/);
  utimesSync(lock, LONG_AGO, LONG_AGO);
  assert.equal((await saveEntry(f.entry, opts(r))).held, null);
  assert.ok(!existsSync(lock));
});

test('savePass reads the registry and reports a non-local locator as held', async () => {
  const f = fixture(), r = runner();
  const registry = join(mkdtempSync(join(tmpdir(), 'clerk-reg-')), 'registry.json');
  writeFileSync(registry, JSON.stringify({ registryRevision: 1, entries: [f.entry, { kind: 'repository', id: 'r2', locator: { mode: 'remote', url: 'x' } }] }));
  const rows = await savePass({ registry, ...opts(r) });
  assert.deepEqual(rows.map((x) => x.id), ['r1', 'r2']);
  assert.equal(rows[0].held, null);
  assert.match(rows[1].held, /local/);
});

test('a deletion that just happened counts as still arriving', async () => {
  const f = fixture(), r = runner();
  mkdirSync(join(f.clone, 'd'));
  writeFileSync(join(f.clone, 'd', 'x.json'), '1\n');
  git(f.clone, 'add', '-A'); git(f.clone, 'commit', '-q', '-m', 'x');
  rmSync(join(f.clone, 'd', 'x.json'));
  mkdirSync(join(f.clone, 'd'), { recursive: true });
  writeFileSync(join(f.clone, 'd', 'keep'), '');
  assert.match((await saveEntry(f.entry, opts(r))).held, /arriving/);
});

test('a path that is not a git repository holds, and nothing is created there', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'clerk-nogit-')), r = runner();
  const res = await saveEntry({ kind: 'repository', id: 'r', locator: { mode: 'local', path: dir } }, opts(r));
  assert.match(res.held, /not a git repository/);
  assert.ok(!existsSync(join(dir, '.git')));
});

test('a branch that moved since the fetch is not overwritten', async () => {
  const f = fixture(), r = runner();
  write(f.clone);
  // the lease fails: the tracking ref says this, the remote holds something else
  const seenByRemote = git(f.seed, 'rev-parse', 'HEAD');
  git(f.seed, 'push', '-q', 'origin', `${seenByRemote}:refs/heads/writes/box`);
  const run = (cmd, args, o) => {
    if (cmd === 'git' && args[0] === 'push') {
      writeFileSync(join(f.seed, 'late.json'), '9\n');
      git(f.seed, 'add', '-A'); git(f.seed, 'commit', '-q', '-m', 'late'); git(f.seed, 'push', '-q', '--force', 'origin', 'HEAD:refs/heads/writes/box');
    }
    return r.run(cmd, args, o);
  };
  const res = await saveEntry(f.entry, { ...opts(r), run });
  assert.match(res.held, /push/);
  assert.match(git(f.bare, 'log', '-1', '--format=%s', 'writes/box'), /late/);
});

test('clerk save runs from anywhere with no programme', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clerk-noprog-')), registry = join(dir, 'registry.json');
  writeFileSync(registry, JSON.stringify({ registryRevision: 1, entries: [] }));
  const out = spawnSync(process.execPath, [new URL('../bin/clerk.mjs', import.meta.url).pathname, 'save', '--registry', registry, '--json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout), []);
});

test('validation runs with the build the entry pins, never the srs on PATH (clerk#314)', async () => {
  const f = fixture(), seen = [], r = runner();
  const run = async (cmd, args, o) => { if (args[0] === 'repo') seen.push(cmd); return r.run(cmd, args, o); };
  write(f.clone);
  const res = await saveEntry(f.entry, opts(r, { run, srs: (p) => `/pinned/for/${p === f.clone ? 'clone' : 'other'}/srs` }));
  assert.equal(res.held, null);
  assert.deepEqual(seen, ['/pinned/for/clone/srs']);
});

// A generated file: gen.md is a.json rendered. The hook writes it and names it, as the programme's render-policy does.
const gen = (clone) => { writeFileSync(join(clone, 'gen.md'), `rendered: ${readFileSync(join(clone, 'a.json'), 'utf8')}`); return ['gen.md']; };

test('a save carries the regenerated file with the records (clerk#316)', async () => {
  const f = fixture(), r = runner();
  write(f.clone, 'a.json', '9\n');
  const res = await saveEntry(f.entry, opts(r, { regenerate: async (p) => gen(p) }));
  assert.equal(res.held, null);
  assert.equal(git(f.bare, 'show', 'writes/box:gen.md'), 'rendered: 9');
  assert.equal(res.uncommitted, 0);
});

test('a rebase that conflicts only on a generated file is re-rendered, not held (clerk#316)', async () => {
  const f = fixture(), r = runner();
  // first pass: records and doc go up and merge; then main moves the doc under the served clone
  write(f.clone, 'a.json', '9\n');
  await saveEntry(f.entry, opts(r, { regenerate: async (p) => gen(p) }));
  writeFileSync(join(f.seed, 'gen.md'), 'theirs\n');
  git(f.seed, 'add', '-A'); git(f.seed, 'commit', '-q', '-m', 'doc moved'); git(f.seed, 'push', '-q', 'origin', 'main');
  write(f.clone, 'a.json', '10\n');
  const res = await saveEntry(f.entry, opts(r, { regenerate: async (p) => gen(p) }));
  assert.equal(res.held, null);
  assert.equal(git(f.bare, 'show', 'writes/box:gen.md'), 'rendered: 10');
  assert.equal(git(f.clone, 'rev-parse', '--abbrev-ref', 'HEAD'), 'served');
});

test('a conflict on anything else still holds, with a hook installed (clerk#316)', async () => {
  const f = fixture(), r = runner();
  writeFileSync(join(f.seed, 'new.json'), 'theirs\n');
  git(f.seed, 'add', '-A'); git(f.seed, 'commit', '-q', '-m', 'theirs'); git(f.seed, 'push', '-q', 'origin', 'main');
  write(f.clone, 'new.json', 'mine\n');
  const res = await saveEntry(f.entry, opts(r, { regenerate: async (p) => gen(p) }));
  assert.match(res.held, /rebase/);
  assert.equal(git(f.clone, 'rev-parse', '--abbrev-ref', 'HEAD'), 'served');
});
