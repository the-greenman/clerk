// Checks before a claim: pure. Same rules for a human and an agent (clerk#21, owner decision f799b6bc).
import { answersOf } from './grounding.mjs';
import { roomOf } from './upkeep.mjs';

// Does this PR/branch take the issue on? Shared with queue's held logic (clerk#275).
// Only a closing keyword (close/closes/closed, fix/fixes/fixed, resolve/resolves/resolved, optional colon) before "#n" or "<repo>#n" in title/body, or a head branch starting "n-".
// A bare mention ("see #n", "Refs #n") does not hold the issue. "#n" prefixed by another repo (srs-lab#25 is not clerk#25) never matches.
// ponytail: a PR in another repo citing repo#n is missed.
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const refersTo = (repo, n, p) => p.repo === repo &&
  (new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\\s+(?:[\\w.-]+/)?(?:${esc(repo)})?#${n}\\b`, 'i').test(`${p.title ?? ''} ${p.body ?? ''}`) || Boolean(p.head?.ref?.startsWith(`${n}-`)));

// issue {repo, number, state, labels[], assignees[], body, timeline?}; timeline: the issue's REST timeline events, oldest first (for an open claim comment); prs: open PRs [{repo, number, title, body, head:{ref}}]; branches: remote branch names of the issue's repo;
// groups: loadGroups(); central: loadCentralGroup() (work in no chartered group's label falls to it; a labelled issue never does); affirmed: Set of problem_id ('SP-nn') affirmed in the programme; actor: id string; ownerActor: settings.ownerActor;
// W: the work-status set (loadWorkflow): its in_progress label is the claim, and a held item (work_hold) is not claimed.
// state: the chartered group's {pause, budget, merged, open} (groupStates); a group lane (not the central group) is refused when it is not 'ok' or has no room (clerk#147).
// A bug (the work_label `bug`) draws on its own budget, so only the pause stops it. overBudget: {reason}: the owner's recorded override of the room, never of a pause.
// -> {ok, reasons[], group, todo[], overridden}. The owner holds builder/reviewer seats by convention (no seat record for humans yet).
// graded: a Confidence and care policy is in force (clerk#156). Then uncertainty about the theory (no Answers: line, or a problem
// not affirmed) is a caution that the policy's care mode answers, never a refusal; collisions, holds and seats still refuse.
// A branch that names the issue but is abandoned does not hold it: no open PR (checked separately), last commit older than
// STALE_DAYS and at least STALE_BEHIND commits behind the default branch. `b`: {aheadBy, behindBy, lastCommitAt}.
const STALE_DAYS = 7, STALE_BEHIND = 20;
export const isStaleBranch = (b, now) => (now - Date.parse(b.lastCommitAt)) / 864e5 >= STALE_DAYS && b.behindBy >= STALE_BEHIND;

export function checkClaim({ issue, prs = [], branches = [], staleBranches = [], groups = [], central, affirmed = new Set(), actor, seat, ownerActor, W, graded = false, state, overBudget }) {
  const reasons = [], cautions = [], unsure = (r) => (graded ? cautions : reasons).push(r), labels = (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));
  const ref = `${issue.repo}#${issue.number}`, no = (r) => reasons.push(r);
  if (issue.state?.toLowerCase() !== 'open') no(`${ref} is not open`);
  const pr = prs.find((p) => refersTo(issue.repo, issue.number, p));
  if (pr) no(`an open PR already references it (${pr.repo}#${pr.number})`);
  const br = branches.find((b) => b.startsWith(`${issue.number}-`));
  if (br) no(`a remote branch already references it (${br})`);
  for (const b of staleBranches.filter((x) => x.startsWith(`${issue.number}-`))) cautions.push(`ignored stale branch ${b} (no open PR, abandoned, far behind the default branch): delete it`);
  const who = (issue.assignees ?? []).map((a) => a.login);
  if (who.length) no(`already assigned (${who.join(', ')})`);
  if (labels.includes(W.inProgress)) no(`already claimed (label "${W.inProgress}")`);
  else { const c = openClaim(issue.timeline, W.inProgress); if (c) no(`already claimed (open claim comment by ${claimActorOf(c)})`); }
  if (labels.includes(W.inReview)) no(`already in review (label "${W.inReview}")`);
  const held = labels.filter((l) => W.holds.includes(l));
  if (held.length) no(`it is held (${held.join(', ')}): answer or clear the hold first`);
  // Jurisdiction: a chartered group's label keeps the issue with that group. Only an issue with no wg: label is the central group's.
  const wg = labels.filter((l) => l.startsWith('wg:'));
  let group = groups.find((g) => labels.includes(g.label));
  if (!group && !wg.length) group = central;
  if (!group) no(wg.length ? `${wg.join(', ')} is not a chartered working group (${groups.map((g) => g.label).join(', ') || 'none chartered'})` : 'it carries no working group label and no central group was given');
  const a = answersOf(issue.body, Boolean(W.bug) && labels.includes(W.bug));
  if (a.bug && !a.problems.length) { /* a bug needs no problem */ }
  else if (a.none !== undefined && !a.problems.length) unsure(`it answers no affirmed problem ("No affirmed problem yet: ${a.none}")`);
  else if (!a.problems.length) unsure('its body has no "Answers: SP-nn" line');
  else if (!a.problems.some((p) => affirmed.has(p))) unsure(`${a.problems.join(', ')} is not affirmed in the programme`);
  if (group) {
    const holds = group.members.some((m) => m.actor === actor && m.role === seat) ||
      (actor === ownerActor && (seat === 'builder' || seat === 'reviewer') && (group.central || group.members.some((m) => m.role === seat)));
    if (!holds) no(`${actor} does not hold the ${seat} seat in ${group.title}`);
  }
  let overridden = null;
  if (group && !group.central && group.inForce === false) no(`${group.label} is not in force: it needs a ratified charter decision and a delegates edge (delegated: ${group.delegated ? 'yes' : 'no'}, ratified charter: ${group.ratifyingDecision ? 'yes' : 'no'})`);
  if (group && !group.central) {
    const room = roomOf(state), bug = labels.includes(W.bug);
    if (!state) no(`the state of ${group.label} was not read: cannot tell whether it is paused or has room`);
    else if (state.pause !== 'ok') no(`${group.label} is ${state.pause}: wait for the owner to acknowledge its reports`);
    else if (room <= 0 && !bug) {
      if (overBudget && actor === ownerActor && overBudget.reason) overridden = { room, reason: overBudget.reason };
      else no(`${group.label} has no room (${state.merged} merged + ${state.open} open of ${state.budget}): wait for the cycle to close, or ask the owner for a ruling${overBudget ? ' (--over-budget is the owner\'s, with a --reason)' : ' (the owner may pass --over-budget --reason)'}`);
    }
  }
  return { ok: !reasons.length, reasons, cautions, group, overridden, todo: ['the epic owned by the group is not checked (no epic-group relation yet, group label is the binding)'] };
}

// The claim comment is the claim's record: "Claimed by <actor> ..." is its machine-readable marker (hand-written claims use it too).
export const claimComment = (actor, seat, group, branch, over) => `Claimed by ${actor} as ${seat} of ${group} (clerk claim). Branch: ${branch}.${over ? ` Over budget (room ${over.room}), owner override: ${over.reason}` : ''}`;
const CLAIM_RE = /^Claimed by (\S+?)[.,:;)]*(?:\s|$)/m;
// The actor a claim comment names ("Claimed by orchestrator session" -> "orchestrator"), or null if it is no claim comment.
export const claimActorOf = (body) => CLAIM_RE.exec(body ?? '')?.[1] ?? null;
// Only the owner's own claim assigns the owner's GitHub account; an agent claim runs under that account and must not.
export const claimAssigns = (actor, ownerActor) => Boolean(ownerActor) && actor === ownerActor;
// The latest claim comment still open: no unlabel of the claim label after it (stale-claims and a released claim both remove the label). -> body or null.
export function openClaim(timeline = [], claimLabel) {
  let open = null;
  for (const e of timeline ?? []) {
    if (e.event === 'commented' && claimActorOf(e.body)) open = e.body;
    else if (e.event === 'unlabeled' && e.label?.name === claimLabel) open = null;
  }
  return open;
}
