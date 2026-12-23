// The one agenda: everything that waits on a role's session, in the order a session takes it. The terminal session, the
// non-interactive session and `clerk agenda --json` (so every web client) read this one list, so they cannot disagree
// about what is waiting. Pure: the adapters read (lib/adapters/agenda.mjs loadAgendaContext), this decides.
import * as A from './agenda.mjs';
import { thread } from './discussion.mjs';
import { FIELDS, EX_FIELDS } from './session.mjs';

const members = (c) => new Set((c?.memberInstanceIds ?? []).map((m) => m.instanceId ?? m));

// ctx: { records, mainLog, parentLogs, groupLogs, runReports, receivedIds, exerciseRecs } as loadAgendaContext returns them;
// reports, acked: the report issue's comments and the acknowledged ones; prs: open owner-gated PRs; ownerMerge: that gate's label.
// -> { 1..5: { key, name, items } }: decisions since the last session, reports, exercises, decisions for this session, merges.
export function agendaSections(ctx, { reports = [], acked = new Set(), prs = [], ownerMerge, isOwner }) {
  const { records, mainLog, parentLogs = [], groupLogs = [], runReports = [], receivedIds = new Set(), exerciseRecs = [] } = ctx;
  return {
    1: { key: 'ratify', name: 'Decisions since the last session', items: A.ratifyItems(records, mainLog, parentLogs) },
    2: { key: 'reports', name: 'Reports', items: isOwner ? A.sessionReportItems(runReports, receivedIds, reports, acked) : [] },
    3: { key: 'exercises', name: 'Exercises', items: A.exerciseItems(exerciseRecs, mainLog) },
    4: { key: 'decide', name: 'Decisions for this session', items: isOwner ? [...groupLogs.flatMap((g) => A.escalationItems(records, g.log, mainLog, A.stewardsOf(g))), ...A.unroutedItems(records, groupLogs, mainLog)] : [] },
    5: { key: 'merges', name: 'Merges', items: A.mergeItems(prs, ownerMerge) },
  };
}

// What a non-interactive session can do with each kind of item (the clerk session flags, docs/tools.md).
export const ACTS = {
  decision: ['ratify', 'set-aside', 'consider', 'edit', 'comment'], escalation: ['ratify', 'set-aside', 'consider', 'edit', 'comment'],
  report: ['receive', 'comment'], 'report-comment': ['receive'], exercise: ['edit', 'comment'], merge: ['merge'],
};

const who = (r) => r.record.createdBy ?? null;
const discussion = (id, ctx) => thread(id, ctx.commentRels ?? [], ctx.commentRecs ?? [])
  .map((t) => ({ id: t.comment.instanceId, depth: t.depth, by: who(t.comment), at: t.comment.record.createdAt ?? null, text: String(A.fv(t.comment).comment_text ?? '') }));
const comesFrom = (id, ctx) => (ctx.derivedRels ?? []).filter((x) => x.sourceId === id).map((x) => x.targetId);
const fields = (r, F) => Object.fromEntries(Object.entries(F).map(([k, f]) => [k, String(A.fv(r)[f] ?? '')]));
const record = (r, kind, F, ctx) => ({ id: r.instanceId, kind, title: String(A.fv(r).title ?? r.instanceId), acts: ACTS[kind], from: who(r),
  group: (ctx.groupLogs ?? []).find((g) => members(g.log).has(r.instanceId))?.title ?? null, createdAt: r.record.createdAt ?? null, updatedAt: r.record.updatedAt ?? null,
  fields: fields(r, F), derivedFrom: comesFrom(r.instanceId, ctx), discussion: discussion(r.instanceId, ctx) });

// The agenda as data: every item carries what it is, who it comes from, what it derives from, its discussion and its acts.
export function agendaData(sections, ctx) {
  const decision = (kind) => (r) => ({ ...record(r, kind, FIELDS, ctx), decisionKind: A.fv(r).decision_kind ?? null, consideredIn: A.consideredIn(r.instanceId, ctx.consideredRels ?? [], ctx.sessionRecs ?? []) });
  const report = (it) => { const rec = it.recordId && (ctx.runReports ?? []).flatMap((x) => x.records).find((r) => r.instanceId === it.recordId);
    return { id: it.instanceId, kind: it.commentOnly ? 'report-comment' : 'report', title: A.reportTitle(it), acts: ACTS[it.commentOnly ? 'report-comment' : 'report'], from: rec ? who(rec) : null,
      group: it.group, cycle: it.cycle, url: it.comment?.html_url ?? null, sections: A.parseReport(it.text), text: it.text,
      paused: /^\s*paused\b/im.test(it.text), discussion: it.recordId ? discussion(it.recordId, ctx) : [] }; };
  const exercise = (r) => ({ ...record(r, 'exercise', EX_FIELDS, ctx), fedInto: A.fedInto(r.instanceId, ctx.derivedRels ?? []) });
  const merge = (p) => ({ id: `${p.repo}#${p.number}`, kind: 'merge', title: String(p.title ?? ''), acts: ACTS.merge, repo: p.repo, number: p.number, url: p.url ?? null, checks: A.checksState(p) });
  const shape = { 1: decision('decision'), 2: report, 3: exercise, 4: decision('escalation'), 5: merge };
  return [1, 2, 3, 4, 5].map((n) => ({ n, key: sections[n].key, name: sections[n].name, items: sections[n].items.map(shape[n]) }));
}
