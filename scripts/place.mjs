#!/usr/bin/env node
// place: where an item belongs (clerk#200): its problem, persona, domain, group, remedies and epics.
//   clerk place <repo#n> [--repo <programme>] [--limit N] [--json]
//   clerk place --text "<words>" [--in <repo>] [--like <problem instance id>] ...   a draft, before an issue exists
// Read-only. A problem the item already names in Answers: comes first; then the problems its words match (srs find, BM25).
import { parseArgs } from 'node:util';
import { repoRoot } from './lib/repo-arg.mjs';
import { srsCli, srs } from '../lib/adapters/cli.mjs';
import { loadSettings } from '../lib/adapters/settings.mjs';
import { loadGroups } from '../lib/adapters/groups.mjs';
import { loadProblemFacts } from '../lib/adapters/care-policy.mjs';
import { issueWithComments } from '../lib/adapters/github.mjs';
import { parentChainRead } from '../lib/adapters/ground.mjs';
import { answersOf } from '../lib/practice/grounding.mjs';
import { placeFor, queryOf, placeText } from '../lib/practice/place.mjs';

const USAGE = 'usage: clerk place <repo#n> | --text "<words>" [--in <repo>] [--like <problem id>] [--repo <programme>] [--limit N] [--json]';
let a;
try { a = parseArgs({ allowPositionals: true, options: { repo: { type: 'string' }, text: { type: 'string' }, in: { type: 'string' }, like: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' } } }); }
catch (e) { console.error(`clerk place: ${e.message}\n${USAGE}`); process.exit(2); }
const m = /^([\w.-]+)#(\d+)$/.exec(a.positionals[0] ?? '');
if (!m && a.values.text === undefined && !a.values.like) { console.error(USAGE); process.exit(2); }

try {
  const programme = repoRoot(), cli = srsCli(programme), st = loadSettings(programme, cli), S = (args) => srs(cli, programme, args);
  const limit = Number(a.values.limit ?? 3);
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`--limit needs a positive integer, got "${a.values.limit}"`);
  const notes = [];
  if (a.values.text !== undefined && !a.values.in) notes.push('no --in <repo>: groups limited to a repository are not considered');
  let ref = a.values.text !== undefined ? 'draft' : a.values.like ? `like ${a.values.like}` : '', repo = a.values.in, title = '', body = a.values.text ?? '';
  if (m) { const i = issueWithComments(`${st.githubOwner}/${m[1]}`, Number(m[2])); ref = `${m[1]}#${m[2]}`; repo = m[1]; title = i.title; body = i.body ?? ''; }
  const records = S(['record', 'list']).records ?? [], relations = S(['relation', 'list']).relations ?? [];
  const problems = records.filter((r) => r.record.typeName === 'problem');
  // problems the item already names, then the ones its words match, then (with --like) the ones similar to a problem
  const named = answersOf(body).problems;
  const stated = named.flatMap((id) => problems.filter((r) => r.record.fieldValues?.problem_id === id).map((r) => ({ instanceId: r.instanceId, stated: true })));
  const hits = (extra) => (S(['find', '--type-name', 'problem', '--projection', 'card', '--limit', '30', ...extra]).result?.hits ?? []).map((h) => ({ instanceId: h.instanceId, score: h.score ?? 0 }));
  for (const id of named) if (!problems.some((r) => r.record.fieldValues?.problem_id === id)) notes.push(`Answers: ${id} names no problem record`);
  const q = queryOf(title, body);
  const matched = [...(a.values.like ? hits(['--similar', a.values.like]) : []), ...(q ? hits(['--text', q, '--match', 'any', '--rank']) : [])];
  const homes = placeFor({ records, relations, groups: loadGroups(programme, cli), repo, candidates: [...stated, ...matched], layers: loadProblemFacts(programme, cli), limit });
  // an item with a parent: does the first proposal's epic agree with where it already sits?
  if (m && homes[0]?.epics.length) {
    const parents = parentChainRead(st.githubOwner, m[1], Number(m[2])).parents.map((x) => x.ref);
    if (parents.length) notes.push(parents.some((r) => homes[0].epics.some((e) => e.ref === r)) ? `first proposal agrees with its parent chain (${parents.join(' < ')})` : `first proposal's epics differ from its parent chain (${parents.join(' < ')})`);
  }
  console.log(a.values.json ? JSON.stringify({ ref, homes, notes }, null, 2) : [placeText(ref, homes), ...notes.map((n) => `note: ${n}`)].join('\n'));
} catch (e) { console.error(`clerk place: ${e.message}`); process.exit(1); }
