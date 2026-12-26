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

// ---- the two acts of the question triage routine (practice/questions.mjs has the rules) ----
import { removeLabel } from './github.mjs';
import { srs, srsCli } from './cli.mjs';
import { loadSettings } from './settings.mjs';
import { loadWorkflow } from './workflow.mjs';
import { loadPrecedent, groupLogId } from './precedent.mjs';
import { covers } from '../practice/precedent.mjs';
import { answerProblems, answerNote, escalationProblems, escalationFields, escalationNote } from '../practice/questions.mjs';

// The held issue an act names, with what the programme says about it. ref: "<repo>#<n>".
function held(repo, ref) {
  const cli = srsCli(repo), st = loadSettings(repo, cli), W = loadWorkflow(repo, cli), [name, n] = String(ref).split('#');
  if (!st.repos.includes(name) || !/^\d+$/.test(n ?? '')) throw new Error(`"${ref}" is not <repo>#<n> in a governed repository (${st.repos.join(', ')})`);
  const slug = `${st.githubOwner}/${name}`, issue = get(`repos/${slug}/issues/${n}`), labels = (issue.labels ?? []).map((l) => l.name);
  if (issue.state !== 'open' || !labels.includes(W.needsInput)) throw new Error(`${ref} is not an open issue held on ${W.needsInput}`);
  const p = loadPrecedent(repo, cli), group = p.groups.find((g) => labels.includes(g.label));
  return { cli, st, W, slug, n: Number(n), issue, labels, p, lane: group?.label ?? 'central', logId: groupLogId(p, group?.label ?? 'central') };
}

// Answer a held issue from a recorded rule: a comment naming the rule, then the hold comes off. A rule given as a programme
// decision id must be ratified, and a warning says when it is not shown to cover the issue's lane (practice/precedent.mjs); any
// other rule is named, not checked.
// -> {problems, plan, done}. Nothing is written unless apply, and nothing at all while there are problems.
export function answerByRule(repo, ref, a, { apply = false } = {}) {
  const h = held(repo, ref), problems = answerProblems(a), warnings = [], drop = (a.drop ?? []).filter((l) => l !== h.W.needsInput);
  for (const l of drop) if (!h.labels.includes(l)) problems.push(`${ref} does not carry the label "${l}"`);
  let ruleTitle = a.ruleTitle ?? null;
  if (/^[0-9a-f]{8}(?:[0-9a-f-]{28})?$/i.test(String(a.rule ?? '').trim())) {
    const id = h.p.decisions.find((d) => d.startsWith(a.rule.trim().toLowerCase()));
    const rec = id && quiet(() => { const r = srs(h.cli, repo, ['record', 'get', id]); return r.record ?? r.instance ?? r; });
    if (!rec) problems.push(`no decision ${a.rule} in the programme`);
    else {
      ruleTitle = rec.fieldValues?.title ?? ruleTitle;
      if (rec.lifecycleState !== 'ratified') problems.push(`decision ${a.rule} is ${rec.lifecycleState}, not ratified: it is not a rule yet`);
      const c = covers({ groupLogId: h.logId, cited: id, logs: h.p.logs, withinBoundary: h.p.withinBoundary, narrows: h.p.narrows, affirmed: h.p.affirmed, decisionIds: new Set(h.p.decisions) });
      // precedent only warns until the boundary chain is recorded (clerk#63: the central log has no boundary yet), so this does too
      if (!c.covered) warnings.push(`decision ${a.rule} is not shown to hold for ${h.lane}: ${c.why}`);
    }
  }
  const note = answerNote({ ...a, ruleTitle }, h.W.needsInput), plan = [`comment on ${ref}`, ...[h.W.needsInput, ...drop].map((l) => `remove the label "${l}"`)];
  if (!apply || problems.length) return { problems, warnings, plan, note, done: [] };
  comment(h.slug, h.n, note);
  for (const l of [h.W.needsInput, ...drop]) removeLabel(h.slug, h.n, l);
  return { problems, warnings, plan, note, done: plan };
}

// Ask the owner properly: one proposed decision with real options, in the log of the lane the issue is in (a group's log, else
// the owner's), and a comment on the issue that names it. The issue stays held. The record is written to the programme checkout:
// the caller commits it and opens the programme pull request.
export function escalate(repo, ref, e, { apply = false } = {}) {
  const h = held(repo, ref), problems = escalationProblems(e);
  if (!h.logId) problems.push(`no decision log for ${h.lane}`);
  const fieldValues = problems.length ? null : escalationFields(e, { ref, url: h.issue.html_url, title: h.issue.title }, h.st.ownerActor);
  const plan = [`a proposed decision in the ${h.lane} log (${String(h.logId).slice(0, 8)})`, `comment on ${ref}`];
  if (!apply || problems.length) return { problems, plan, fieldValues, done: [] };
  const p = srs(h.cli, repo, ['record', 'create', '--container', h.logId, '--type', 'governance/decision'], { fieldValues }), id = (p.record ?? p.instance ?? p).instanceId;
  srs(h.cli, repo, ['record', 'transition', '--id', id], { to: 'proposed' });
  comment(h.slug, h.n, escalationNote(id, e));
  return { problems, plan, fieldValues, id, done: [`decision ${id}`, `comment on ${ref}`] };
}
