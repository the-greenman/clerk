// Is a programme checkout the programme as it is on main? The reading tools (desk, agenda, session) report the
// working tree they are pointed at, so a checkout on another branch or behind origin/main reports a stale
// decision state with nothing saying so (clerk#318). I/O lives here; the verdict is a pure function of the facts.
import { execFileSync } from 'node:child_process';

const git = (repo, args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }).trim();

// facts: { branch: string|null (null = detached), behind: number|null (null = origin/main unknown) } -> problem text or null.
export function mainLineProblem({ branch, behind, main = 'main' }) {
  const why = [];
  if (branch && branch !== main) why.push(`it is on branch "${branch}", not ${main}`);
  if (behind > 0) why.push(`it is ${behind} commit${behind === 1 ? '' : 's'} behind origin/${main}`);
  return why.length ? `this checkout is not the programme as it is on ${main}: ${why.join(' and ')}, so decisions already ratified on main would show as waiting. Update it (git switch main && git pull), point --repo at an up-to-date main checkout, or pass --allow-stale to read it as it is.` : null;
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
    let branch = null;
    try { branch = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']) || null; } catch { /* detached */ }
    let behind = null;
    try { behind = Number(git(repo, ['rev-list', '--count', `HEAD..origin/${main}`])); } catch { /* no origin/main */ }
    return mainLineProblem({ branch, behind, main });
  } catch { return null; }
}
