// The mechanical triage of issues held on a human's answer (the needs-input label): no judgement, only what the issue, its
// labels and its comments say. Most such issues are a worker's stop, not a question for the owner (owner, 2026-12-23: "the
// same sequence of false questions"; decision d1aa198b: the owner is asked only what the owner can review). Pure.

// Comments that mention the label or a question without being a stop: the stale-claim notice and label housekeeping.
const NOISE = /^\s*(?:Auto-reclaimed:|Removed `|Joined by the flow keeper|Narrowed by|Widened at)/i;
const STOP = /needs owner|needs.input|\bquestion\b|not taken|guard tripped|stopp(?:ed|ing)\b|did not start|nothing built|not (?:a bug|reproducible)/i;
// A worker saying the work is already on the default branch.
const SAYS_DONE = /already (?:implemented|landed|merged|done|fixed|on (?:master|main))|close (?:it|this|#\d+)?\s*as (?:done|completed|fixed|met)|(?:looks|is|as) (?:done|met)\b|(?:done|fixed|completed|implemented|met) by (?:PR )?#?\w+|issue'?s? own guard says this is done|could not reproduce|not reproducible|reproduction: none/i;
const QUESTION = [/\*{0,2}Questions?\b[^:\n]{0,40}:\*{0,2}\s*([^\n]+(?:\n(?!\s*\n|[-*] (?:\*\*)?(?:figures|friction|landed_as|action)\b)[^\n]+)*)/i, /needs owner\s*[:—–-]+\s*([^\n]+)/i];
const OPTIONS = /\boptions?\b|\(a\)[\s\S]*\(b\)|\(1\)[\s\S]*\(2\)|(?:^|\n)\s*1\.\s[\s\S]*\n\s*2\.\s/i;
const ASKS = /landed_as|\bQuestions?\b[^:\n]{0,40}:|needs owner/i; // a stop in the run-report form, preferred over a later remark about it

// The last comment in which a worker stopped, or null. comments: [{by, at, body}], oldest first.
export function stopOf(comments = []) {
  const real = [...comments].reverse().filter((x) => !NOISE.test(x.body ?? ''));
  const c = real.find((x) => ASKS.test(x.body ?? '')) ?? real.find((x) => STOP.test(x.body ?? ''));
  if (!c) return null;
  const body = String(c.body), q = QUESTION.map((re) => re.exec(body)?.[1]).find(Boolean);
  return { at: c.at ?? null, by: /<!--\s*actor:\s*([^\s>]+)\s*-->/.exec(body)?.[1] ?? c.by ?? null, saysDone: SAYS_DONE.test(body),
    question: q ? q.replace(/\s+/g, ' ').trim().slice(0, 600) : null, hasOptions: OPTIONS.test(body) || /\bor\b[^?]*\?/i.test(q ?? ''),
    // what the stop cites as the change that did the work: PR or issue numbers, and commit ids
    cites: { numbers: [...new Set([...body.matchAll(/(?:^|[\s(])#(\d+)\b/g)].map((m) => Number(m[1])))], commits: [...new Set([...body.matchAll(/\b[0-9a-f]{7,40}\b/g)].map((m) => m[0]).filter((s) => /[a-f]/.test(s) && /\d/.test(s)))] } };
}

// Does a merged change claim this issue as its own work? Its title or branch names the number, or its body closes it; a body
// that only `Refs` it says the change is partial. change: {title, body?, headRef?}.
export function claimsIssue(change, n) {
  const title = String(change.title ?? ''), body = String(change.body ?? ''), num = `#${n}\\b`;
  if (new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s*:?\\s+(?:[\\w.-]+/)?(?:[\\w.-]+)?${num}`, 'i').test(body)) return true;
  if (new RegExp(`\\brefs?\\s*:?\\s+(?:[\\w.-]+/)?(?:[\\w.-]+)?${num}`, 'i').test(body)) return false;
  return new RegExp(num).test(title) || new RegExp(`(?:^|/)${n}-`).test(String(change.headRef ?? ''));
}

export const VERDICTS = {
  done: 'Done: close',
  'said-done': 'A worker says it is done, unconfirmed',
  parked: 'Parked: not asking yet',
  'lane-mismatch': 'Body and label disagree on the lane',
  'not-ready': 'Labelled ready with no technical plan',
  'no-question': 'Stopped, with no alternatives stated',
  question: 'A question with alternatives',
};

// issue: {number, body, labels: [names]}; stop: stopOf(); confirmed: the merged changes the stop cites that claim this issue,
// [{ref, title}]; L: the workflow's label names {ready, lane, parked}. -> {verdict, label, why, question, by, at}
export function questionVerdict(issue, stop, confirmed = [], L = {}) {
  const has = (l) => l && (issue.labels ?? []).includes(l), body = String(issue.body ?? '');
  const [verdict, why] = stop?.saysDone && confirmed.length ? ['done', `${confirmed.map((c) => c.ref).join(', ')} merged as this issue's work, and ${stop.by ?? 'a worker'} then found nothing left to build`]
    : stop?.saysDone ? ['said-done', `${stop.by ?? 'a worker'} reports it done, but no merged change it cites names this issue`]
    : has(L.parked) ? ['parked', 'the issue is parked, so nothing is waiting on an answer']
    : has(L.lane) && /\bLane:\s*attended\b/i.test(body) ? ['lane-mismatch', `the body says "Lane: attended" and the label says ${L.lane}`]
    : stop?.question && stop.hasOptions ? ['question', 'the stop states a question and alternatives; whether a recorded rule already answers it is not checked here']
    : has(L.ready) && !/^##\s*Technical plan\b/mi.test(body) ? ['not-ready', `labelled ${L.ready} with no "## Technical plan" section`]
    : ['no-question', stop ? 'the stop states no alternatives to choose between' : 'no stop comment says what is asked'];
  return { verdict, label: VERDICTS[verdict], why, question: stop?.question ?? null, by: stop?.by ?? null, at: stop?.at ?? null };
}

// The comment a mechanical close leaves, so a wrong close is seen and undone.
export const closeNote = (t) => `Closed by the clerk's question triage: ${t.why}. Reopen it if work remains.`;
