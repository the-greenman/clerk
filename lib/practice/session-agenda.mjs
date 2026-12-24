// The one agenda: everything that waits on a role's session, in the order a session takes it. The terminal session, the
// non-interactive session and `clerk agenda --json` (so every web client) read this one list, so they cannot disagree
// about what is waiting. Pure: the adapters read (lib/adapters/agenda.mjs loadAgendaContext), this decides.
import * as A from './agenda.mjs';
import { thread } from './discussion.mjs';
import { FIELDS, EX_FIELDS } from './session.mjs';
import { parseDecisions, ownerQuestion } from './pr-decisions.mjs';

const members = (c) => new Set((c?.memberInstanceIds ?? []).map((m) => m.instanceId ?? m));

// ctx: { records, mainLog, parentLogs, groupLogs, runReports, receivedIds, exerciseRecs } as loadAgendaContext returns them;
// reports, acked: the report issue's comments and the acknowledged ones; prs: open owner-gated PRs; ownerMerge: that gate's label;
// questions: open issues held on a human's answer (the needs-input label), [{repo, number, title, url, createdAt}].
// -> { 1..6: { key, name, items } }: decisions since the last session, reports, exercises, decisions for this session, merges,
// questions. Merges lists what can be merged now; its `held` are the owner's merges that cannot be yet (draft, checks, conflicts).
export function agendaSections(ctx, { reports = [], acked = new Set(), prs = [], ownerMerge, questions = [], isOwner }) {
  const ready = A.mergeItems(prs, ownerMerge);
  const { records, mainLog, parentLogs = [], groupLogs = [], runReports = [], receivedIds = new Set(), exerciseRecs = [] } = ctx;
  return {
    1: { key: 'ratify', name: 'Decisions since the last session', items: A.ratifyItems(records, mainLog, parentLogs) },
    2: { key: 'reports', name: 'Reports', items: isOwner ? A.sessionReportItems(runReports, receivedIds, reports, acked) : [] },
    3: { key: 'exercises', name: 'Exercises', items: A.exerciseItems(exerciseRecs, mainLog) },
    4: { key: 'decide', name: 'Decisions for this session', items: isOwner ? [...groupLogs.flatMap((g) => A.escalationItems(records, g.log, mainLog, A.stewardsOf(g))), ...A.unroutedItems(records, groupLogs, mainLog)] : [] },
    5: { key: 'merges', name: 'Merges', items: ready, held: prs.filter((p) => !ready.includes(p)) },
    6: { key: 'questions', name: 'Questions waiting on you', items: isOwner ? [...questions].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))) : [] },
  };
}

// What a non-interactive session can do with each kind of item (the clerk session flags, docs/tools.md).
export const ACTS = {
  decision: ['ratify', 'set-aside', 'consider', 'edit', 'comment'], escalation: ['ratify', 'set-aside', 'consider', 'edit', 'comment'],
  report: ['receive', 'comment'], 'report-comment': ['receive'], exercise: ['edit', 'comment'], merge: ['merge'],
  'merge-held': [], question: [], // nothing a session takes: a held merge waits on its checks or its author, a question is answered on its issue
};

// Why an owner's merge cannot be merged yet, in the owner's words.
const heldBecause = (p) => (p.isDraft ? 'still a draft' : { BLOCKED: 'blocked: a required check or review is missing', BEHIND: 'behind its base branch', DIRTY: 'has merge conflicts',
  UNSTABLE: 'a check is failing', UNKNOWN: 'GitHub has not worked out whether it can merge' }[p.mergeStateStatus] ?? `not mergeable (${String(p.mergeStateStatus).toLowerCase()})`);
const days = (iso, now) => Math.max(0, Math.floor((Date.parse(now) - Date.parse(iso)) / 864e5));

// The asks that are not records, for the terminal agenda: the owner's merges that are held, and the questions waiting on an answer.
export function askLines(sections, now) {
  const held = sections[5].held ?? [], qs = sections[6].items;
  return [...(held.length ? [`Your merges that cannot merge yet: ${held.length}`, ...held.map((p) => `  ${p.repo}#${p.number} ${heldBecause(p)}: ${String(p.title).slice(0, 70)}`)] : []),
    ...(qs.length ? [`Questions waiting on you (needs-input), oldest first: ${qs.length}`, ...qs.map((i) => `  ${i.repo}#${i.number} (${days(i.createdAt, now)} days): ${String(i.title).slice(0, 70)}`)] : [])];
}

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
  const merge = (ready) => (p) => ({ id: `${p.repo}#${p.number}`, kind: ready ? 'merge' : 'merge-held', title: String(p.title ?? ''), acts: ACTS[ready ? 'merge' : 'merge-held'], repo: p.repo, number: p.number,
    url: p.url ?? null, headSha: p.headSha ?? null, updatedAt: p.updatedAt ?? null, checks: p.checks ?? A.checksState(p), ready, heldBecause: ready ? null : heldBecause(p),
    asked: ownerQuestion(parseDecisions(p.body ?? '')) }); // what the PR asks the owner (its srs-decisions block, else its "Decision asked:" line), or null
  const question = (i) => ({ id: `${i.repo}#${i.number}`, kind: 'question', title: String(i.title ?? ''), acts: ACTS.question, repo: i.repo, number: i.number, url: i.url ?? null, createdAt: i.createdAt ?? null, triage: i.triage ?? null });
  const shape = { 1: decision('decision'), 2: report, 3: exercise, 4: decision('escalation'), 6: question };
  return [1, 2, 3, 4, 5, 6].map((n) => ({ n, key: sections[n].key, name: sections[n].name,
    items: n === 5 ? [...sections[5].items.map(merge(true)), ...(sections[5].held ?? []).map(merge(false))] : sections[n].items.map(shape[n]) }));
}

// The owner's asks as clerk serve's desk snapshot holds them (clerk desk --json), in the shape agendaSections takes:
// the open PRs on the owner-merge gate and the needs-input issues, with the time the desk was read.
export const asksFromDesk = (desk) => ({ at: desk.now ?? null, unread: [],
  prs: (desk.prs ?? []).filter((p) => (p.labels ?? []).includes(desk.gates?.owner)).map((p) => ({ repo: p.repo, number: p.number, title: p.title, body: p.body, url: p.url,
    isDraft: p.draft, mergeStateStatus: p.mergeState, labels: p.labels.map((name) => ({ name })), updatedAt: p.updatedAt, checks: p.checks })),
  questions: (desk.needsInput ?? []).map((i) => ({ repo: i.ref.split('#')[0], number: Number(i.ref.split('#')[1]), title: i.title, url: i.url, createdAt: i.createdAt })) });
