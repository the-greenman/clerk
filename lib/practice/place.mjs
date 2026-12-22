// Where an item belongs (clerk#200): from the problems it matches, walk each to its persona-in-domain, domain, group,
// remedies and the epics that implement them. Pure and read-only: it proposes, it never files or links anything.
// The walk is the one the flow check and the roadmap already make (held-by, in-domain, holds-domain, answers, implements);
// canonOf makes the Suggestions and Affirmed copies of one record a single stop.
import { canonOf } from './canon.mjs';

const last = (t) => String(t).split('/').pop();

// records: `srs record list` rows [{instanceId, record}]; relations: [{relationType, sourceId, targetId}];
// groups: loadGroups() [{label, title, domains, repos}]; repo: the item's repository;
// candidates: [{instanceId, score?, stated?}] problems, best first (stated ones first, then text matches); layers: problemFacts() by problem_id.
// -> [{problem:{id, title, layer, score?, stated?}, persona, domain, groups:[label], remedies:[{id, title}], epics:[{ref, title}], gaps:[string]}], at most `limit`
export function placeFor({ records, relations, groups = [], repo, candidates, layers = {}, limit = 3 }) {
  const canon = canonOf(relations, records), by = new Map(records.map((r) => [r.instanceId, r.record]));
  const copies = (id) => records.filter((r) => canon(r.instanceId) === canon(id)).map((r) => r.instanceId);
  const out = (type, ids) => relations.filter((x) => last(x.relationType) === type && ids.includes(x.sourceId)).map((x) => x.targetId);
  const into = (type, ids) => relations.filter((x) => last(x.relationType) === type && ids.includes(x.targetId)).map((x) => x.sourceId);
  const typed = (ids, ...types) => [...new Map(ids.filter((i) => types.includes(by.get(i)?.typeName)).map((i) => [canon(i), i])).values()];
  const title = (id) => by.get(id)?.fieldValues?.title ?? id;
  const seen = new Set(), homes = [];
  for (const c of candidates) {
    const key = canon(c.instanceId);
    if (seen.has(key) || !by.has(c.instanceId)) continue;
    seen.add(key);
    const ids = copies(c.instanceId), f = by.get(c.instanceId).fieldValues ?? {}, gaps = [];
    const layer = layers[f.problem_id]?.layer ?? null;
    if (layer === 'set-aside') continue; // a set-aside problem grounds nothing (flow)
    const personas = typed(out('held-by', ids), 'persona-in-domain', 'persona');
    const domains = typed(out('in-domain', personas.flatMap(copies)), 'domain');
    const held = domains.flatMap(copies).map(canon);
    const holders = groups.filter((g) => (g.domains ?? []).some((d) => held.includes(canon(d))) && (!g.repos?.length || g.repos.includes(repo)));
    const remedies = typed(into('answers', ids), 'remedy');
    const epicIds = [...into('answers', ids), ...into('implements', remedies.flatMap(copies))];
    const epics = typed(epicIds, 'epic').map((i) => ({ ref: [].concat(by.get(i).fieldValues?.issue_ref ?? [])[0], title: title(i) })).filter((e) => e.ref);
    if (!personas.length) gaps.push('no persona holds this problem');
    else if (!domains.length) gaps.push('its persona is in no domain');
    if (domains.length && !holders.length) gaps.push('no group that works in this repository holds the domain: the central lane takes it');
    if (!remedies.length) gaps.push('no remedy answers it yet');
    if (!epics.length) gaps.push('no epic implements a remedy for it');
    homes.push({ problem: { id: f.problem_id ?? null, title: f.title ?? title(c.instanceId), layer, ...(c.score !== undefined ? { score: c.score } : {}), ...(c.stated ? { stated: true } : {}) },
      persona: personas[0] ? title(personas[0]) : null, domain: domains[0] ? title(domains[0]) : null,
      groups: holders.map((g) => g.label ?? g.title), remedies: remedies.map((i) => ({ id: i.slice(0, 8), title: title(i) })), epics, gaps });
    if (homes.length >= limit) break;
  }
  return homes;
}

// The words of an item worth searching: title, then body without code blocks, links and the filing header lines.
export function queryOf(title = '', body = '') {
  const text = `${title}\n${(body ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/^[\s>*_-]*(?:Answers|Part of|Remedy|Ruling|Blocked by):.*$/gim, ' ')}`;
  return [...new Set(text.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? [])].slice(0, 60).join(' ');
}

export function placeText(ref, homes) {
  if (!homes.length) return `${ref}: no problem matches; suggest one (srs find --type com.semanticops.method/problem), then name it in Answers:`;
  return [`${ref}: ${homes.length} proposed home${homes.length > 1 ? 's' : ''}`, ...homes.flatMap((h, i) => [
    `${i + 1}. ${h.problem.id ?? '(no id)'} "${h.problem.title}" [${h.problem.layer ?? 'no layer'}]${h.problem.stated ? ' (stated in Answers:)' : h.problem.score !== undefined ? ` (match ${h.problem.score.toFixed(1)})` : ''}`,
    `   persona: ${h.persona ?? '-'}; domain: ${h.domain ?? '-'}; group: ${h.groups.join(', ') || (h.domain ? 'central lane' : '-')}`,
    `   remedies: ${h.remedies.map((r) => `${r.id} ${r.title}`).join('; ') || '-'}`,
    `   epics: ${h.epics.map((e) => `${e.ref} ${e.title}`).join('; ') || '-'}`,
    ...h.gaps.map((g) => `   gap: ${g}`)])].join('\n');
}
