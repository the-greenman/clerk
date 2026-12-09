// Is a programme checkout the programme as it is on main? The reading tools (desk, agenda, session) report the
// working tree they are pointed at, so a checkout behind origin/main reports a stale decision state with nothing
// saying so (clerk#318). Only staleness counts, never the branch name: a /session copy is its own branch at the
// tip of main by design, because recording the session commits and opens a PR (clerk#324). I/O lives here; the
// verdict is a pure function of the facts.
import { execFileSync } from 'node:child_process';

const git = (repo, args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }).trim();

// facts: { behind: number|null (null = origin/main unknown) } -> problem text or null.
export function mainLineProblem({ behind, main = 'main' }) {
  if (!(behind > 0)) return null;
  return `this checkout is not the programme as it is on ${main}: it is ${behind} commit${behind === 1 ? '' : 's'} behind origin/${main}, so decisions already ratified on ${main} would show as waiting. Update it (pull, or rebase onto origin/${main}), point --repo at an up-to-date checkout, or pass --allow-stale to read it as it is.`;
}

// Reads the facts (a quiet fetch first, best effort) and returns the problem, or null. Anything git cannot answer
// (not a git checkout, no origin/main, offline) is not a problem: the guard refuses only on what it can prove.
export function checkMainLine(repo) {
  try {
    // the programme's default branch: origin/HEAD, else whichever of main or master exists on origin (srs-programme's is master)
    let main = null;
    try { main = git(repo, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).replace(/^origin\//, ''); } catch { /* not set */ }
    for (const b of main ? [] : ['main', 'master']) { try { git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/origin/${b}`]); main = b; break; } catch { /* next */ } }
    if (!main) return null;
    try { git(repo, ['fetch', '--quiet', 'origin', main]); } catch { /* offline: use the ref as it is */ }
    let behind = null;
    try { behind = Number(git(repo, ['rev-list', '--count', `HEAD..origin/${main}`])); } catch { /* no origin/main */ }
    return mainLineProblem({ behind, main });
  } catch { return null; }
}
