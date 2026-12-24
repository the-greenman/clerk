// Depth of context per domain: what is linked behind it, read as a profile and never as one score (decision 22191de7,
// finding cfb88628). Pure, so the dream, the snapshot's clients and the control room all count the same way.
const M = 'com.semanticops.method/';
const title = (r) => r.f?.title ?? r.label ?? '';

/** The day a vignette was said: the date its title carries, else the day it was recorded. */
export const saidOn = (name, createdAt) => /20\d\d-\d\d-\d\d/.exec(name ?? '')?.[0] ?? (createdAt?.slice(0, 10) || null);

/**
 * One row per domain name; a suggestion and its affirmed copy share a title and count once.
 * @param {{ records: { id: string, type: string, label?: string | null, f?: Record<string, any> }[], relations: { type: string, s: string, t: string }[], vignettes?: { id: string, day: string | null }[] }} snap
 */
export function domainDepth({ records, relations, vignettes = [] }) {
  const day = new Map(vignettes.filter((v) => v.day).map((v) => [v.id, v.day]));
  const of = (type) => records.filter((r) => r.type === type);
  const out = new Map(), into = new Map();
  const push = (m, k, v) => (m.get(k) ?? m.set(k, []).get(k)).push(v);
  for (const { type, s, t } of relations) { push(out, s, [type, t]); push(into, t, [type, s]); }
  const outOf = (i) => out.get(i) ?? [], intoOf = (i) => into.get(i) ?? [];

  // Vignettes behind x: those that evidence it, and those reached along derived-from (up to 3 hops).
  const wordsOf = (x, seen = new Set(), depth = 0) => {
    for (const [k, s] of intoOf(x)) if (k === 'evidences' && day.has(s)) seen.add(s);
    for (const [k, t] of outOf(x)) if (k === 'derived-from' && !seen.has(t)) { seen.add(t); if (!day.has(t) && depth < 3) wordsOf(t, seen, depth + 1); }
    return new Set([...seen].filter((v) => day.has(v)));
  };
  const rows = new Map();
  const domainTitle = new Map(of('domain').map((d) => [d.id, title(d)]));
  for (const [id, n] of domainTitle) {
    const d = rows.get(n) ?? rows.set(n, { said: new Set(), problems: new Map(), evidence: new Set(), answers: new Set() }).get(n);
    for (const v of wordsOf(id)) d.said.add(v); // words about the domain itself, before any problem is named there
  }
  const home = new Map();
  for (const p of of('persona-in-domain')) for (const [k, t] of outOf(p.id)) if (k === `${M}in-domain` && domainTitle.has(t)) home.set(p.id, domainTitle.get(t));
  for (const p of of('problem')) for (const [k, t] of outOf(p.id)) if (k === `${M}held-by` && home.has(t)) {
    const d = rows.get(home.get(t)), words = d.problems.get(title(p)) ?? d.problems.set(title(p), new Set()).get(title(p));
    for (const v of wordsOf(p.id)) words.add(v);
    for (const [kk, s] of intoOf(p.id)) { if (kk === 'evidences') d.evidence.add(s); if (kk === `${M}answers`) d.answers.add(s); }
  }
  const daysOf = (vs) => [...new Set([...vs].map((v) => day.get(v)))].sort();
  return [...rows].map(([domain, d]) => {
    const all = new Set([...d.said, ...[...d.problems.values()].flatMap((s) => [...s])]), days = daysOf(all);
    const recurring = [...d.problems].filter(([, vs]) => daysOf(vs).length >= 2).map(([n]) => n).sort();
    return { domain, problems: d.problems.size, problems_with_owner_words: [...d.problems.values()].filter((s) => s.size).length,
      vignettes: all.size, said_of_domain: d.said.size, days: days.length, span: days.length ? `${days[0]} to ${days.at(-1)}` : '', last: days.at(-1) ?? null,
      recurring_problems: recurring.length, recurring, evidence: d.evidence.size, answers: d.answers.size };
  }).sort((a, b) => b.days - a.days || b.recurring_problems - a.recurring_problems || b.vignettes - a.vignettes);
}
