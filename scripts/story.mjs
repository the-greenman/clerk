#!/usr/bin/env node
// clerk story: capture vignettes verbatim by conversation; list by conversation or topic (clerk#199). No affirm command.
//   clerk story capture --conversation <id> --title T --topic a --topic b [--date YYYY-MM-DD] < text
//   clerk story conversation new --title T [--topic a ...] [--summary S] [--date D]
//   clerk story list --conversation <id> | --topic <slug>      clerk story derived <vignette id>
//   Common: --repo <programme> [--container <Narrative explorations id>] [--json]
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { capture, newConversation, list, derived } from '../lib/adapters/story.mjs';

let a;
try {
  a = parseArgs({ allowPositionals: true, options: {
    repo: { type: 'string', default: process.cwd() }, conversation: { type: 'string' }, title: { type: 'string' }, summary: { type: 'string' },
    topic: { type: 'string', multiple: true }, date: { type: 'string' }, container: { type: 'string' }, agent: { type: 'string' }, json: { type: 'boolean' },
  } });
} catch (e) { console.error(`clerk story: ${e.message}`); process.exit(2); }
const v = a.values, [cmd, sub] = a.positionals, today = new Date().toISOString().slice(0, 10);
const usage = () => { console.error('usage: clerk story capture|conversation new|list|derived (see the header of scripts/story.mjs)'); process.exit(2); };
const out = (x, text) => console.log(v.json ? JSON.stringify(x, null, 2) : text);
try {
  if (cmd === 'capture') {
    if (!v.conversation || !v.title) usage();
    const r = capture(v.repo, { conversation: v.conversation, title: v.title, date: v.date ?? today, text: readFileSync(0, 'utf8'), topics: v.topic ?? [], container: v.container, agent: v.agent });
    out(r, `captured ${r.id} in ${r.conversation}`);
  } else if (cmd === 'conversation' && sub === 'new') {
    if (!v.title) usage();
    const r = newConversation(v.repo, { title: v.title, date: v.date ?? today, summary: v.summary, topics: v.topic ?? [], container: v.container });
    out(r, `conversation ${r.id} (identity ${r.identity})`);
  } else if (cmd === 'list') {
    if (!v.conversation === !v.topic?.[0]) usage();
    const rows = list(v.repo, { conversation: v.conversation, topic: v.topic?.[0] });
    out(rows, rows.map((n) => `${n.id}  ${n.title}`).join('\n') || '(none)');
  } else if (cmd === 'derived') {
    if (!sub) usage();
    const ids = derived(v.repo, sub);
    out(ids, ids.join('\n') || '(none)');
  } else usage();
} catch (e) { console.error(`clerk story: ${e.message}`); process.exit(1); }
