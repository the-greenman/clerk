// The owner-side reads behind the agenda (bin/clerk.mjs) and the desk (adapters/desk.mjs): one copy. Tolerant where the
// programme repository lacks a type: a missing type is an empty list, never a failure.
import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ghJson } from './cli.mjs';
import { writeAtomic } from './sync.mjs';
import { triageIssue } from './questions.mjs';
import { asksFromDesk } from '../practice/session-agenda.mjs';
import { list, openPRsLabelled } from './github.mjs';
import * as A from '../practice/agenda.mjs';
import { COMMENT_TYPE, COMMENTS_ON } from '../practice/discussion.mjs';
import { OWNER_LOG, resolveContext } from '../practice/roles.mjs';

const rows = (p) => p.records ?? p.instances ?? [];
const memberSet = (c) => new Set((c.memberInstanceIds ?? []).map((m) => m.instanceId ?? m));

// S: (args) -> srs payload. groupLogs: groups with their log container. -> {receivedIds, runReports:[{group, label, records}]}
export function loadReports(S, groupLogs) {
  let receivedIds = new Set(), runReports = [];
  try { receivedIds = new Set((S(['relation', 'list', '--type', 'com.semanticops.programme/receives']).relations ?? []).map((x) => x.targetId)); } catch { /* no receives yet */ }
  try {
    const rl = rows(S(['record', 'list', '--type', 'com.mudemocracy.stewardship/run-report']));
    runReports = groupLogs.map((g) => ({ group: g.title, label: g.label, records: rl.filter((r) => memberSet(g.log).has(r.instanceId)) }));
  } catch { /* no run-reports */ }
  return { receivedIds, runReports };
}

// The report issue's latest marked report comments and the ids the owner acknowledged with a +1. reportIssue: "<owner>/<repo>/issues/<n>".
export function loadReportComments(reportIssue, ownerLogin) {
  const comments = list(`repos/${reportIssue}/comments?per_page=100`)
    .map(({ id, body, created_at, author_association, html_url }) => ({ id, body, created_at, author_association, html_url }));
  // ponytail: only the latest 5 reports that ask for a receipt are checked for a +1; older ones are history.
  const reports = A.agendaReports(comments), asking = reports.filter((c) => A.forOwner(c) !== 0);
  const reactions = Object.fromEntries(asking.map((c) => [c.id, ghJson(['api', `repos/${reportIssue.split('/issues')[0]}/issues/comments/${c.id}/reactions`])]));
  const acked = new Set(asking.filter((c) => reactions[c.id].some((x) => x.content === '+1' && x.user?.login === ownerLogin)).map((c) => c.id));
  return { reports, acked };
}

// A group's queue, live via gh REST: { ready: ordered issues, inFlight, merged, budget }, or null when unreadable.
// gr: a group with its log; decisions: governance/decision records; state: groupState(repo, gr); W: loadWorkflow(repo).
export function groupQueue(ghOwner, gr, decisions, state, W) {
  try {
    const issues = gr.repos.flatMap((r) => list(`repos/${ghOwner}/${r}/issues?labels=${encodeURIComponent(`${W.ready},${gr.label}`)}&state=open&per_page=100`).filter((i) => !i.pull_request)
      .map((i) => ({ number: i.number, title: i.title, created_at: i.created_at, assignee: i.assignee != null, labels: i.labels.map((l) => l.name), repo: r })))
      .filter((i) => !i.assignee && !W.isHeld(i.labels)); // ponytail: the builder also drops issues with a branch or PR; not checked here
    const inFlight = gr.repos.reduce((n, r) => n + openPRsLabelled(ghOwner, r, gr.label, { light: true }).length, 0);
    return { ready: A.orderQueue(issues, A.localPriorities(decisions.filter((r) => memberSet(gr.log).has(r.instanceId)))), inFlight, merged: Number(state.merged) || 0, budget: Number(state.budget) || gr.budget };
  } catch { return null; /* queue unknown */ }
}

// Stalled work for the agenda (clerk#38): live via gh REST, tolerant of failure (an unreadable repo is skipped, never fatal).
// Branches with an open or merged PR are skipped; branches are remote only; paging stops at 100 per repo (ponytail). epicRefs: ["repo#n"]; repos: governed repo names. Local worktrees are not read (a cloud session has none); branches stand in for them.
export function loadStalled(ghOwner, repos, epicRefs, now, opts, W) {
  const safe = (f, dflt) => { try { return f(); } catch { return dflt; } };
  const json = (path) => ghJson(['api', path]);
  const claims = repos.flatMap((r) => safe(() => json(`repos/${ghOwner}/${r}/issues?labels=${encodeURIComponent(W.inProgress)}&state=open&per_page=100`), [])
    .filter((i) => !i.pull_request).map((i) => ({ ref: `${r}#${i.number}`, updatedAt: i.updated_at })));
  const branches = repos.flatMap((r) => safe(() => {
    const def = json(`repos/${ghOwner}/${r}`).default_branch;
    // a branch with an open PR is in review and one whose PR merged is done (squash merges leave ahead_by > 0): neither is stalled
    const settled = new Set(json(`repos/${ghOwner}/${r}/pulls?state=all&per_page=100`).filter((p) => p.state === 'open' || p.merged_at).map((p) => p.head.ref));
    return json(`repos/${ghOwner}/${r}/branches?per_page=100`).filter((b) => b.name !== def && !settled.has(b.name)).flatMap((b) => safe(() => {
      const c = json(`repos/${ghOwner}/${r}/compare/${def}...${b.name}?per_page=1`); // ahead_by is exact; the head's own date comes from the head commit, as compare lists oldest first
      if (!(c.ahead_by > 0)) return [];
      return [{ repo: r, name: b.name, aheadBy: c.ahead_by, lastCommitAt: json(`repos/${ghOwner}/${r}/commits/${b.commit.sha}`).commit.committer.date }];
    }, []));
  }, []));
  const epics = epicRefs.flatMap((ref) => safe(() => {
    const [r, n] = ref.split('#'), e = json(`repos/${ghOwner}/${r}/issues/${n}`);
    if (e.state !== 'open') return [];
    const kids = json(`repos/${ghOwner}/${r}/issues/${n}/sub_issues?per_page=100`); // a failed read skips the epic: judging it on its own date alone would call a busy epic quiet
    return [{ ref, activityAt: [e.updated_at, ...kids.map((k) => k.updated_at)].sort().at(-1) }];
  }, []));
  return A.stalledItems({ claims, branches, epics }, now, opts);
}

// Everything a role's session reads from the programme repository, read once: the decisions, the role's log and its parents,
// each group's log, the people who may attend, and what the agenda's sections and screens draw on (reports, exercises,
// discussion, earlier sessions). S: (args) -> srs payload; groups: loadGroups(); roleCfg: authorise(). Tolerant of a missing type.
export function loadAgendaContext(S, groups, roleCfg, isOwner) {
  const tryRows = (type) => { try { return rows(S(['record', 'list', '--type', type])); } catch { return []; } };
  const tryRels = (type) => { try { return S(['relation', 'list', '--type', type]).relations ?? []; } catch { return []; } };
  const records = rows(S(['record', 'list', '--type', 'governance/decision']));
  const containers = S(['container', 'list']).containers;
  const getLog = (id) => S(['container', 'get', id]).container;
  const ownerLog = getLog(containers.find((c) => c.title === OWNER_LOG).containerId);
  const roleRecs = rows(S(['record', 'list', '--type', 'governance/role']));
  const people = [...roleRecs, ...rows(S(['record', 'list', '--type', 'com.mudemocracy.stewardship/agent']))].map((r) => ({ id: r.instanceId, name: r.record.fieldValues?.title ?? r.instanceId }));
  const role = resolveContext(roleCfg, roleRecs, containers);
  const groupLogs = groups.map((g) => ({ ...g, log: getLog(g.logId) })); // each chartered group's own decision log
  return { records, containers, ownerLog, people, role, mainLog: getLog(role.logId), groupLogs,
    parentLogs: role.logId === ownerLog.containerId ? [] : [ownerLog], // the SemanticOps log is the parent of every group log; the owner's log has none
    consideredRels: tryRels('com.semanticops.programme/considers'), sessionRecs: tryRows('com.semanticops.programme/session'),
    ...(isOwner ? loadReports(S, groupLogs) : { receivedIds: new Set(), runReports: [] }), // reports are the owner's
    exerciseRecs: tryRows(A.EXERCISE_TYPE), derivedRels: tryRels('derived-from'), commentRecs: tryRows(COMMENT_TYPE), commentRels: tryRels(COMMENTS_ON) };
}

// The owner's asks that live on GitHub, not in records: every open PR carrying the owner-merge gate, and every open issue
// held on a human's answer, each with its mechanical triage (practice/questions.mjs). W: loadWorkflow(). A repository that cannot be read is named in `unread`, never fatal.
export function loadOwnerAsks(owner, repos, W, { prs: withPrs = true } = {}) {
  const prs = [], questions = [], unread = [];
  for (const r of repos) {
    try {
      if (withPrs) prs.push(...openPRsLabelled(owner, r, W.gates.owner));
      questions.push(...list(`repos/${owner}/${r}/issues?labels=${encodeURIComponent(W.needsInput)}&state=open&per_page=100`).filter((i) => !i.pull_request)
        .map((i) => ({ repo: r, number: i.number, title: i.title, url: i.html_url, createdAt: i.created_at, triage: triageIssue(owner, r, i, { ready: W.ready, lane: W.lane, parked: W.parked }) })));
    } catch { unread.push(r); }
  }
  return { prs, questions, unread, at: new Date().toISOString() };
}

// The asks as last read, with no GitHub call: the newer of this command's own last scan (asks.json) and the desk snapshot clerk
// serve keeps (desk.json), both in the clerk's state directory. null when neither is there.
const stateDir = () => process.env.CLERK_STATE_DIR || join(homedir(), '.local', 'state', 'clerk');
const readJson = (file) => { try { return JSON.parse(readFileSync(join(stateDir(), file), 'utf8')); } catch { return null; } };
export function cachedOwnerAsks() {
  const own = readJson('asks.json'), desk = readJson('desk.json');
  return [own, desk && asksFromDesk(desk)].filter((a) => a?.at).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] ?? null;
}
export function saveOwnerAsks(asks) { try { mkdirSync(stateDir(), { recursive: true }); writeAtomic(join(stateDir(), 'asks.json'), JSON.stringify(asks)); } catch { /* a cache: losing it costs one scan */ } }
