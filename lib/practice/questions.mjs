// The mechanical triage of issues held on a human's answer (the needs-input label): no judgement, only what the issue, its
// labels and its comments say. Most such issues are a worker's stop, not a question for the owner (owner, 2026-12-23: "the
// same sequence of false questions"; decision d1aa198b: the owner is asked only what the owner can review). Pure.

// Comments that mention the label or a question without being a stop: the stale-claim notice and label housekeeping.
const NOISE = /^\s*(?:Auto-reclaimed:|Removed `|Joined by the flow keeper|Narrowed by|Widened at)/i;
const STOP = /needs owner|needs.input|\bquestion\b|not taken|guard tripped|stopp(?:ed|ing)\b|did not start|nothing built|not (?:a bug|reproducible)/i;
// A worker saying the work is already on the default branch.
const SAYS_DONE = /already (?:implemented|landed|merged|done|fixed|on (?:master|main))|close (?:it|this|#\d+)?\s*as (?:done|completed|fixed|met)|(?:looks|is|as) (?:done|met)\b|(?:done|fixed|completed|implemented|met) by (?:PR )?#?\w+|issue'?s? own guard says this is done|could not reproduce|not reproducible|reproduction: none/i;
const QUESTION = [/\*{0,2}Questions?\b[^:\n]{0,40}:\*{0,2}\s*([^\n]+(?:\n(?!\s*\n|[-*] (?:\*\*)?(?:figures|friction|landed_as|action)\b|(?:Kind|Context|Options|Recommendation|Rules read):)[^\n]+)*)/i, /needs owner\s*[:—–-]+\s*([^\n]+)/i];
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
    cites: { numbers: [...new Set([...body.matchAll(/(?:^|[\s(]|[\w.-])#(\d+)\b/g)].map((m) => Number(m[1])))], commits: [...new Set([...body.matchAll(/\b[0-9a-f]{7,40}\b/g)].map((m) => m[0]).filter((s) => /[a-f]/.test(s) && /\d/.test(s)))] } };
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

// ---- what a triage routine does with a stop that is not done: answer it from a recorded rule, or ask the owner properly ----

// The kinds of ask (clerk#329). An implementation question is never the owner's: a rule answers it, or the worker decides.
export const ASK_KINDS = ['meaning', 'product', 'policy', 'priority', 'dependency', 'one-way-door', 'implementation'];

// a: {rule, ruleTitle?, why, answer}. -> the problems that stop an answer by rule ([] = none).
export function answerProblems(a = {}) {
  const need = (k, what) => (String(a[k] ?? '').trim() ? [] : [`${what} is missing (--${k})`]);
  return [...need('rule', 'the rule that answers it'), ...need('why', 'why the rule applies to this issue'), ...need('answer', 'the answer')];
}

// The comment an answer by rule leaves: what was decided, on which rule, and how to object.
export const answerNote = (a, label) => [`**Answered by rule, not by the owner.** ${String(a.answer).trim()}`, '',
  `- Rule: ${String(a.rule).trim()}${a.ruleTitle ? ` (${a.ruleTitle})` : ''}`, `- Why it applies here: ${String(a.why).trim()}`,
  `- If the rule does not fit, put \`${label}\` back with the question, at least two options with what each leads to, and a recommendation.`].join('\n');

// e: {kind, question, context, matters, options: [{action, leads_to}], recommend, statement, rationale, revisit_when}.
// -> the problems that stop it reaching the owner ([] = none). The owner is asked only what the owner can judge from the ask itself.
export function escalationProblems(e = {}) {
  const out = [], t = (k) => String(e[k] ?? '').trim(), opts = Array.isArray(e.options) ? e.options : [];
  if (!ASK_KINDS.includes(e.kind)) out.push(`kind must be one of ${ASK_KINDS.join(', ')}`);
  else if (e.kind === 'implementation') out.push('an implementation question is not the owner\'s: answer it by a recorded rule, or decide it in the work and say why');
  if (!/\?\s*$/.test(t('question'))) out.push('question must be one question, ending in a question mark');
  for (const [k, what] of [['context', 'the facts, in plain words'], ['matters', 'why it matters to the owner'], ['statement', 'the recommendation as the statement a ratification would make'], ['rationale', 'why that is recommended'], ['revisit_when', 'what would show it was wrong']])
    if (!t(k)) out.push(`${k} is missing: ${what}`);
  if (opts.length < 2) out.push('at least two options that could really be chosen');
  opts.forEach((o, i) => { if (!String(o?.action ?? '').trim() || !String(o?.leads_to ?? '').trim()) out.push(`option ${i + 1} needs an action and what it leads to`); });
  if (new Set(opts.map((o) => String(o?.action ?? '').trim().toLowerCase())).size !== opts.length) out.push('two options are the same');
  if (opts.length && !opts.some((o) => String(o?.action ?? '').trim() === t('recommend'))) out.push('recommend must be the action of one of the options, word for word');
  return out;
}

// The proposed decision an escalation becomes (governance/decision field values). issue: {ref, url, title}.
export function escalationFields(e, issue, ownerActor) {
  const letter = (i) => String.fromCharCode(65 + i);
  return {
    title: `Escalation: ${String(e.question).trim()}`.slice(0, 240), decision_question: String(e.question).trim(),
    context: `${String(e.context).trim()}\n\nRaised on ${issue.ref} "${issue.title}" (${issue.url}), which waits on this answer. Kind of question: ${e.kind}.`,
    friction: String(e.matters).trim(),
    alternatives_considered: e.options.map((o, i) => `${letter(i)}. ${String(o.action).trim()} Leads to: ${String(o.leads_to).trim()}`).join('\n'),
    decision_statement: String(e.statement).trim(),
    rationale: `Recommended: ${letter(e.options.findIndex((o) => String(o.action).trim() === String(e.recommend).trim()))}. ${String(e.rationale).trim()}`,
    revisit_when: String(e.revisit_when).trim(), next_steps: `When answered: say so on ${issue.ref} and take the hold off it.`, owner: ownerActor,
  };
}

// The comment that points the issue at its escalation.
export const escalationNote = (id, e) => `**Asked of the owner as a proposed decision** \`${id.slice(0, 8)}\`: ${String(e.question).trim()}\n\nIt is on the agenda of the next session with its options and a recommendation. This issue stays held until it is answered there.`;
