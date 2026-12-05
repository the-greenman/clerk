// Precedent is local (clerk#63): a cited decision covers a group only if it sits in a decision log whose boundary is the group's own
// boundary or one it narrows from. Pure: the adapter reads the records. A decision's scope is the log container it is a member of;
// a log's boundary is the one boundary its members are `within-boundary` of. No new fields.
//   logs: [{id, title, members: [instanceId]}]    withinBoundary, narrows: [{sourceId, targetId}]    affirmed: Set of ids

const EXTERNAL = /^(RFC|ADR|I)-\d+$/i;

export const memberIds = (container) => (container?.memberInstanceIds ?? []).map((m) => (typeof m === 'string' ? m : m.instanceId));
export const toLog = (c) => ({ id: c.containerId ?? c.id, title: c.title, members: memberIds(c) });

// Every log holding the decision (an id may be an 8-character prefix).
export const logsOf = (d, logs) => logs.filter((l) => l.members.some((m) => m === d || (d.length >= 8 && m.startsWith(d))));

// The log's boundary: the one target its members point at by within-boundary. {boundary} or {issue: 'no boundary' | 'ambiguous boundary'}.
export function boundaryOfLog(log, withinBoundary) {
  const mine = new Set(log.members), targets = [...new Set(withinBoundary.filter((r) => mine.has(r.sourceId)).map((r) => r.targetId))];
  if (log.boundaryId) return { boundary: log.boundaryId }; // a log container may itself be linked (the central log, one relation)
  return targets.length === 1 ? { boundary: targets[0] } : { issue: targets.length === 0 ? 'no boundary' : 'ambiguous boundary' };
}

// A boundary and every boundary it narrows from, nearest first. Cycle-safe.
export function ancestors(b, narrows) {
  const out = [], seen = new Set();
  for (let cur = b; cur && !seen.has(cur); cur = narrows.find((r) => r.sourceId === cur)?.targetId) { seen.add(cur); out.push(cur); }
  return out;
}

// group: the group's own log id (or 'central'-style title); cited: a decision id or prefix.
// -> {covered, checked, why, provisional, path}. Not covered is an escalation; never sideways, never from a child.
export function covers({ groupLogId, cited, logs, withinBoundary = [], narrows = [], affirmed = new Set(), decisionIds = null }) {
  const not = (why) => ({ covered: false, checked: true, why, provisional: false, path: [] });
  const known = decisionIds ? [...decisionIds].some((i) => i === cited || (cited.length >= 8 && i.startsWith(cited))) : true;
  if (EXTERNAL.test(cited)) return { covered: true, checked: false, why: `${cited} is an external record: not checked`, provisional: false, path: [] };
  if (!known) return not(`${cited} is not a decision in the programme records`);
  const group = logs.find((l) => l.id === groupLogId);
  if (!group) return not(`group log ${groupLogId} not found`);
  const mine = boundaryOfLog(group, withinBoundary);
  if (!mine.boundary) return not(`the group's log has ${mine.issue}`);
  const held = logsOf(cited, logs);
  if (!held.length) return not(`${cited} is in no decision log`);
  const chain = ancestors(mine.boundary, narrows);
  for (const l of held) {
    const b = boundaryOfLog(l, withinBoundary);
    if (!b.boundary) continue;
    const at = chain.indexOf(b.boundary);
    if (at >= 0) {
      const path = chain.slice(0, at + 1);
      return { covered: true, checked: true, why: `${cited} is in "${l.title}", ${at === 0 ? "the group's own log" : 'a log of a boundary this group narrows from'}`, provisional: path.some((x) => !affirmed.has(x)), path };
    }
  }
  return not(`${cited} sits only in ${held.map((l) => `"${l.title}"`).join(', ')}, outside the group's boundary chain`);
}

// Decisions in zero or several logs, and logs with no or an ambiguous boundary: what `clerk check` warns about.
export function logIssues(decisionIds, logs, withinBoundary = []) {
  const out = [];
  for (const d of decisionIds) {
    const n = logsOf(d, logs).length;
    if (n !== 1) out.push({ kind: n === 0 ? 'in no log' : 'in several logs', id: d, logs: logsOf(d, logs).map((l) => l.title) });
  }
  for (const l of logs) { const b = boundaryOfLog(l, withinBoundary); if (b.issue) out.push({ kind: `log has ${b.issue}`, id: l.id, logs: [l.title] }); }
  return out;
}
