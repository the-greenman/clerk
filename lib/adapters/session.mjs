// A session is sometimes a meeting, sometimes a working session or a review at a desk. A decision is ratified (or set aside) in
// exactly one session, at the right level and quorum; before that it may be considered in many, edited in place.
// ONE session record is made in the context's decision log, as the acting actor, then a signed commit and an auto-merge PR.
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { srs } from './cli.mjs';
import { createPR, enableAutoMerge, createIssue } from './github.mjs';
import { fv, NO_WORK } from '../practice/agenda.mjs';
import { COMMENT_TYPE, COMMENTS_ON, buildSourceRef } from '../practice/discussion.mjs';
import { PREFIX, FIELDS, EX_FIELDS, actsInOrder, stamp, heldAtIso, sessionTitle, summarise, plan, MAIN_LOG, assertQuorum, needsTranscript, RATIFYING, framingWarnings, assertWork, parseWork } from '../practice/session.mjs';

// Repos that disallow auto-merge throw here; the gate:auto-merge label lets pr-upkeep merge instead.
const autoMergeOn = (slug, { url, number }, label, log) => { try { enableAutoMerge(slug, number); } catch { log(`auto-merge not enabled; pr-upkeep merges ${url} by its ${label} label`); } };
const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const makeRel = (S) => (relationType, target, from) => S(['relation', 'create'], { relationId: randomUUID(), relationType: relationType.includes('/') || relationType === 'derived-from' ? relationType : PREFIX + relationType, sourceInstanceId: from, targetInstanceId: target, createdAt: new Date().toISOString() });

// The one place a comment is written: record (+ optional sourceRef) and its comments-on relation. Used by sessions and by postComments.
function writeComment(S, rel, decisionId, m, transcriptId) {
  const ref = buildSourceRef(m.cite, m.role, { transcriptId, note: m.note });
  const cm = S(['record', 'create', '--type', COMMENT_TYPE], { fieldValues: { comment_text: m.text }, ...(ref ? { sourceRefs: [ref] } : {}) }).record;
  rel(COMMENTS_ON, m.replyTo ?? decisionId, cm.instanceId ?? cm.id);
}

// Comments between sessions are discussion: only comment records and comments-on relations. No session, attended-by,
// considers or quorum. A transcript, if given, is attached as a source document for the comment to cite (nothing to link it to).
// autoMerge: the auto-merge gate label (loadWorkflow(repo).gates.auto), for the PRs both of these open.
export function postComments({ cli, programme, wt = fileURLToPath(new URL('../../scripts/wt', import.meta.url)), now = new Date(), choices, transcript, dryRun, clerkedBy, autoMerge, log = console.log }) {
  const ms = choices.flatMap((c) => (c.comments ?? []).map((m) => [c, m]));
  if (!ms.length) return log('No comments to post.');
  if (needsTranscript(choices) && !transcript) throw new Error('a comment cites "transcript" but no transcript was given');
  ms.forEach(([, m]) => buildSourceRef(m.cite, m.role, { transcriptId: 'dry-run', note: m.note }));
  const title = `Comment on ${[...new Set(ms.map(([c]) => c.title))].join(', ')}`;
  if (dryRun) return log(`[dry run] would create ${ms.length} comment${ms.length > 1 ? 's' : ''} (no session), commit, push and open a PR titled "${title}":${transcript ? `\n  attach ${basename(transcript)} as a source document (sessions/${heldAtIso(now).slice(0, 10)})` : ''}${plan(choices, false)}`);
  let slug = `comment-${now.toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
  const base = programme.wtBase;
  if (existsSync(join(base, slug))) slug += '-' + randomUUID().slice(0, 4);
  sh(wt, ['new', programme.name, slug]);
  const repo = join(base, slug);
  const S = (args, input) => srs(cli, repo, args, input);
  const rel = makeRel(S);
  const transcriptId = transcript && S(['attachment', 'add', transcript, '--subdir', `sessions/${heldAtIso(now).slice(0, 10)}`, '--title', `Transcript ${basename(transcript)}`]).documentId;
  for (const [c, m] of ms) writeComment(S, rel, c.id, m, transcriptId);
  S(['repo', 'validate']);
  sh('git', ['add', '-A'], repo);
  sh('git', ['commit', '-q', '-m', title], repo);
  sh('git', ['push', '-q', '-u', 'origin', slug], repo);
  if (!autoMerge) throw new Error('no auto-merge gate label (programme label bindings): the PR is not opened');
  const pr = createPR({ slug: programme.slug, base: programme.defaultBranch, head: slug, title, labels: [autoMerge],
    body: `Discussion between sessions, posted by the clerk. Comments on ${ms.length} item(s); no session record.${clerkedBy ? `\nClerked by: ${clerkedBy}` : ''}` });
  const { url } = pr;
  autoMergeOn(programme.slug, pr, autoMerge, log); // a session PR is the record of ratification: nothing left to review, so it merges on green (gate:auto-merge stays as the upkeep fallback)
  log(`Comment posted. PR: ${url}`);
  return url;
}

// Every item a session would write against must exist in the copy it writes to (clerk#116): the agenda may have been read from a
// prepared copy with uncommitted or unmerged records. Returns the ids S cannot resolve; synthetic comment-only items are skipped.
export function missingItems(S, choices) {
  const ids = [...new Set(choices.flatMap((c) => [...(c.commentOnly ? [] : [c.id]), ...(c.comments ?? []).map((m) => m.replyTo).filter(Boolean)]))];
  return ids.filter((id) => { try { S(['record', 'get', id]); return false; } catch { return true; } });
}

// The owner's words (comments, edits) in one block: kept in the acts file and printed on any failure, so a half-run loses none.
export function pendingWords(choices) {
  return choices.flatMap((c) => [...(c.comments ?? []).map((m) => ({ on: c.id, title: c.title, kind: 'comment', ...(m.replyTo ? { replyTo: m.replyTo } : {}), text: m.text })),
    ...[...(c.action === 'other' ? [{ field: 'resolution', text: c.text }] : []), ...(c.edits ?? [])].map((e) => ({ on: c.id, title: c.title, kind: 'edit', field: e.field, text: e.text }))]);
}

// The one code path for ending a session, used by the TUI and by `clerk session`.
export function endSession({ cli, programme, repos = [], ghOwner, wt = fileURLToPath(new URL('../../scripts/wt', import.meta.url)), now = new Date(), role, choices, attendees, convened = 'ad-hoc', quorum, transcript, dryRun, clerkedBy, autoMerge, log = console.log }) {
  if (!choices.length) return log('Nothing taken up; no session to record.');
  assertQuorum(choices, quorum);
  assertWork(choices, repos); // clerk#328: before anything is written
  if (needsTranscript(choices) && !transcript) throw new Error('a comment cites "transcript" but no transcript was given');
  const refs = (c) => c.comments?.forEach((m) => buildSourceRef(m.cite, m.role, { transcriptId: 'dry-run', note: m.note })); // validate citations before anything is written
  choices.forEach(refs);
  const title = sessionTitle(now, role.context);
  const summary = summarise(choices, title, attendees) + (clerkedBy ? `\nClerked by: ${clerkedBy}` : '');
  if (dryRun) return log(`[dry run] would create a worktree, ONE session record in the ${role.context} log, relations and a PR:\nheld_at: ${heldAtIso(now)} (${convened})\n${summary}${transcript ? `\nTranscript: ${basename(transcript)} attached as a source document (sessions/${heldAtIso(now).slice(0, 10)}) and linked to the session` : ''}${plan(choices)}`);
  // minute-stamped like comments: an earlier session's worktree is pruned once merged, but its branch outlives it
  let slug = `session-${now.toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
  const base = programme.wtBase;
  if (existsSync(join(base, slug))) slug += '-' + randomUUID().slice(0, 4);
  sh(wt, ['new', programme.name, slug]);
  const repo = join(base, slug);
  const S = (args, input) => srs(cli, repo, args, input);
  const missing = missingItems(S, choices); // before any write: nothing is created in a copy that lacks what the session is about
  if (missing.length) {
    try { const common = sh('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], repo).trim(); sh('git', ['--git-dir', common, 'worktree', 'remove', '--force', repo]); sh('git', ['--git-dir', common, 'branch', '-D', slug]); } catch { /* best effort: the refusal below is the point */ }
    throw new Error(`not on master, cannot be recorded yet: ${missing.join(', ')}. Merge the proposal to master first, then hold the session from master. Nothing was written. Your words, kept:\n${JSON.stringify(pendingWords(choices), null, 2)}`);
  }
  const words = pendingWords(choices);
  try {
  const session = S(['record', 'create', '--container', role.logId, '--type', PREFIX + 'session'],
    { fieldValues: { title, held_at: heldAtIso(now), convened, session_status: 'ended', summary } }).record;
  const sid = session.instanceId ?? session.id;
  const rel0 = makeRel(S);
  const rel = (relationType, target, from = sid) => rel0(relationType, target, from);

  let transcriptId;
  if (transcript) { // the transcript is a source document linked to the session record; a comment may cite it
    transcriptId = S(['attachment', 'add', transcript, '--subdir', `sessions/${heldAtIso(now).slice(0, 10)}`, '--title', `Transcript: ${title}`]).documentId;
    S(['attachment', 'link', sid, transcriptId]);
  }
  const acts = actsInOrder(choices);
  if (acts.length || words.length) { // act provenance is a source document linked to the session, keyed per act: createdAt stays the write time and core is unchanged
    const f = join(mkdtempSync(join(tmpdir(), 'acts-')), `acts-${slug}.json`); // named per session: the day's folder may already hold one
    writeFileSync(f, JSON.stringify({ session: sid, acts, words }, null, 2) + '\n');
    S(['attachment', 'link', sid, S(['attachment', 'add', f, '--subdir', `sessions/${heldAtIso(now).slice(0, 10)}`, '--title', `Acts: ${title}`]).documentId]);
  }
  for (const a of attendees) rel('attended-by', a.id);
  for (const c of choices) {
    const edits = [...(c.action === 'other' ? [{ field: 'resolution', text: c.text }] : []), ...(c.edits ?? [])];
    if (edits.length) { // whole-object update, in place; the decision stays as it is
      const cur = S(['record', 'get', c.id]).record;
      S(['record', 'update', c.id], { fieldValues: { ...fv({ record: cur }), ...Object.fromEntries(edits.map((e) => [(c.exercise ? EX_FIELDS : FIELDS)[e.field], e.text])) } });
    }
    if (c.commentOnly) continue; // a comment-only report lives on GitHub, not in SRS
    if (c.action === 'receive') rel('receives', c.id);
    else if (!c.report) rel({ setaside: 'sets-aside', consider: 'considers' }[c.action] ?? 'ratifies', c.id);
    for (const m of c.comments ?? []) writeComment(S, rel0, c.id, m, transcriptId);
    for (const p of c.proposals ?? []) { // a proposal drafted from an exercise: proposed, in the same log, derived-from it
      for (const w of framingWarnings({ statement: p.resolution, revisit_when: p.review, decision_kind: p.kind })) log(`${w.level}: proposal "${p.question.slice(0, 40)}": ${w.text}`);
      const d = S(['record', 'create', '--container', role.logId, '--type', 'governance/decision'], { fieldValues: { title: p.question, decision_question: p.question, decision_statement: p.resolution } }).record;
      rel0('derived-from', c.id, d.instanceId ?? d.id);
      S(['record', 'transition', '--id', d.instanceId ?? d.id], { to: 'proposed' }); // new decisions start as draft; a proposal must show on the next agenda
    }
    if (c.action === 'accept' || c.action === 'other') S(['container', 'members', 'add', role.logId, c.id]);
    if (RATIFYING.includes(c.action)) S(['record', 'transition', '--id', c.id], { to: c.action === 'setaside' ? 'abandoned' : 'ratified' });
    if (c.noWork && c.action !== 'setaside') { const cur = S(['record', 'get', c.id]).record; S(['record', 'update', c.id], { fieldValues: cur.fieldValues, tags: [...new Set([...(cur.tags ?? []), NO_WORK])] }); } // clerk#328
  }
  S(['repo', 'validate']);
  } catch (e) { // a mid-run failure leaves a half-session in the worktree: say where, and give the words back
    e.message += `\nThe session was only partly written in ${repo}. Your words, kept:\n${JSON.stringify(words, null, 2)}`;
    throw e;
  }
  sh('git', ['add', '-A'], repo);
  sh('git', ['commit', '-q', '-m', summary], repo);
  sh('git', ['push', '-q', '-u', 'origin', slug], repo);
  if (!autoMerge) throw new Error('no auto-merge gate label (programme label bindings): the PR is not opened');
  const pr = createPR({ slug: programme.slug, base: programme.defaultBranch, head: slug, title, labels: [autoMerge],
    body: `A session of the ${role.context} group, recorded by the clerk.\n\n${summary}` });
  const { url } = pr;
  autoMergeOn(programme.slug, pr, autoMerge, log); // a session PR is the record of ratification: nothing left to review, so it merges on green (gate:auto-merge stays as the upkeep fallback)
  for (const c of choices.filter((x) => x.work)) { // clerk#328: the work each ratified decision calls for, filed citing it; a failure leaves the decision for `clerk check` to list
    const w = parseWork(c.work, repos);
    try { log(`Filed ${createIssue(`${ghOwner}/${w.repo}`, w.title, `Ruling: decision ${c.id.slice(0, 8)} (${c.title}), ratified in ${url}\n\nFiled by the clerk when the session ratified it.`)}`); }
    catch (e) { log(`could not file the issue for decision ${c.id.slice(0, 8)}: ${String(e.message).split('\n')[0]}; clerk check lists it`); }
  }
  log(`Session recorded. PR: ${url}`);
  return url;
}
