// Depth of context per domain: the owner's words, recurring problems, evidence and answers behind it. Read-only; prints JSON.
// clerk dream-depth --repo <programme> [--srs <path>]. The counting is lib/practice/depth.mjs.
import { flags, call, find, pool } from './lib.mjs';
import { domainDepth, saidOn } from '../../lib/practice/depth.mjs';

const f = flags(), M = 'com.semanticops.method';
const records = (await Promise.all(['domain', 'persona-in-domain', 'problem'].map(async (type) => (await find(f, '--type', `${M}/${type}`)).map((h) => ({ id: h.instanceId, type, label: h.label }))))).flat();
const relations = (await call(f, ['relation', 'list'])).relations.map((l) => ({ type: l.relationType, s: l.sourceId, t: l.targetId }));
const vignettes = (await find(f, '--tier', '0', '--tag', 'vignette')).map((h) => ({ id: h.instanceId, day: saidOn(h.label) }));
await pool(vignettes.filter((v) => !v.day), async (v) => { v.day = saidOn('', (await call(f, ['note', 'get', v.id])).note.createdAt); });
const rows = domainDepth({ records, relations, vignettes });
console.log(JSON.stringify({ domains_with_problems: rows.filter((r) => r.problems).length, domains_with_words: rows.filter((r) => r.vignettes).length, domain_names: rows.length,
  vignettes: vignettes.filter((v) => v.day).length, undated: vignettes.filter((v) => !v.day).length, rows }, null, 1));
