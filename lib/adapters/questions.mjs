// The question triage's reads and its one write: an issue's comments, the merged changes its stop cites, and closing a done
// issue with a note. The judgement-free rules are practice/questions.mjs.
import { get, list, comment, closeIssue } from './github.mjs';
import { stopOf, claimsIssue, questionVerdict, closeNote } from '../practice/questions.mjs';

const quiet = (f) => { try { return f(); } catch { return null; } };

// The merged changes a stop cites that claim issue n as their work: PRs of the same repository, and commits on its default branch.
function confirmedBy(slug, n, cites) {
  const prs = cites.numbers.filter((k) => k !== n).slice(0, 8).map((k) => quiet(() => get(`repos/${slug}/pulls/${k}`)))
    .filter((p) => p?.merged_at && claimsIssue({ title: p.title, body: p.body, headRef: p.head?.ref }, n)).map((p) => ({ ref: `#${p.number}`, title: p.title }));
  const commits = cites.commits.slice(0, 8).map((sha) => quiet(() => get(`repos/${slug}/commits/${sha}`)))
    .filter((c) => c?.sha && claimsIssue({ title: c.commit.message.split('\n')[0], body: c.commit.message }, n)
      && ['behind', 'identical'].includes(quiet(() => get(`repos/${slug}/compare/${get(`repos/${slug}`).default_branch}...${c.sha}`))?.status))
    .map((c) => ({ ref: c.sha.slice(0, 8), title: c.commit.message.split('\n')[0] }));
  return [...prs, ...commits];
}

// issue: a REST issue row. L: {ready, lane, parked} label names. -> questionVerdict(); a read that fails leaves it untriaged (null).
export function triageIssue(owner, repo, issue, L) {
  return quiet(() => {
    const slug = `${owner}/${repo}`, labels = (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));
    const stop = stopOf(list(`repos/${slug}/issues/${issue.number}/comments?per_page=100`).map((c) => ({ by: c.user?.login ?? null, at: c.created_at, body: c.body ?? '' })));
    return questionVerdict({ number: issue.number, body: issue.body, labels }, stop, stop?.saysDone ? confirmedBy(slug, issue.number, stop.cites) : [], L);
  });
}

// Close a question the triage found done, leaving the evidence. Signed like every clerk write.
export function closeDone(owner, q) { const slug = `${owner}/${q.repo}`; comment(slug, q.number, closeNote(q.triage)); closeIssue(slug, q.number); }
