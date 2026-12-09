import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkMainLine, mainLineProblem } from '../lib/adapters/main-line.mjs';

const CLERK = new URL('../bin/clerk.mjs', import.meta.url).pathname;
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' }).trim();
const commit = (dir, name) => { writeFileSync(join(dir, name), name); git(dir, 'add', '.'); git(dir, 'commit', '-qm', name); };

// a bare origin with two commits on main, and a clone that stopped at the first
function fixture(branch = 'main') {
  const root = mkdtempSync(join(tmpdir(), 'mainline-'));
  const origin = join(root, 'origin.git'), work = join(root, 'work'), clone = join(root, 'clone');
  git(root, 'init', '-q', '--bare', '-b', branch, origin);
  git(root, 'clone', '-q', origin, work);
  git(work, 'checkout', '-q', '-b', branch);
  mkdirSync(join(work, '.srs'));
  commit(work, '.srs/marker'); git(work, 'push', '-q', 'origin', branch);
  git(root, 'clone', '-q', origin, clone);
  commit(work, 'b'); git(work, 'push', '-q', 'origin', branch);
  return { clone, work };
}

test('a checkout behind origin/main is refused, naming the lag', () => {
  const p = checkMainLine(fixture().clone);
  assert.match(p, /1 commit behind origin\/main/);
  assert.match(p, /--allow-stale/);
});

test('a branch at the tip of main is fine: a /session copy is its own branch by design (clerk#324)', () => {
  const { work } = fixture();
  git(work, 'checkout', '-q', '-b', 'session-20261209-170135');
  assert.equal(checkMainLine(work), null);
  commit(work, 'session record'); // ahead of main, with the session's own commit
  assert.equal(checkMainLine(work), null);
});

test('a branch behind main is refused, as any stale checkout is', () => {
  const { clone } = fixture();
  git(clone, 'checkout', '-q', '-b', 'session-old');
  assert.match(checkMainLine(clone), /1 commit behind origin\/main/);
});

test('an up-to-date main checkout, and a detached HEAD at main, are fine', () => {
  const { clone } = fixture();
  git(clone, 'pull', '-q');
  assert.equal(checkMainLine(clone), null);
  git(clone, 'checkout', '-q', '--detach');
  assert.equal(checkMainLine(clone), null);
});

test('what git cannot answer is not a problem', () => {
  assert.equal(checkMainLine(mkdtempSync(join(tmpdir(), 'nogit-'))), null);
  assert.equal(mainLineProblem({ behind: null }), null);
});

test('clerk desk from a stale checkout refuses with exit 2, before reading anything', () => {
  const { clone } = fixture();
  const r = spawnSync(process.execPath, [CLERK, 'desk', '--repo', clone], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /1 commit behind origin\/main/);
});

test('--allow-stale reads the checkout anyway (it then fails on this fixture having no settings, not on staleness)', () => {
  const { clone } = fixture();
  const r = spawnSync(process.execPath, [CLERK, 'desk', '--repo', clone, '--allow-stale'], { encoding: 'utf8' });
  assert.notEqual(r.status, 2);
  assert.doesNotMatch(r.stderr, /behind origin\/main/);
});

test('a programme whose default branch is master is judged against origin/master, not refused for not being main', () => {
  const { clone, work } = fixture('master');
  git(clone, 'pull', '-q');
  assert.equal(checkMainLine(clone), null);
  commit(work, 'c'); git(work, 'push', '-q', 'origin', 'master');
  assert.match(checkMainLine(clone), /1 commit behind origin\/master/);
});
