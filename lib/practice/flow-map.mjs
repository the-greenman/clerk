// The development flow as one tree of parts with arrows, for drawing. Pure: records in, plain data out.
// Depth is place in the outline, never a field, so the same part shape serves a phase, a step and a move.
const NS = 'com.semanticops.handbook/';
const MAP_TITLE = 'The development flow', JOURNEYS_TITLE = 'The journeys';

export function flowMap({ parts, elements, flows, comments = [], containers, relations }) {
  const map = containers.find((c) => c.title === MAP_TITLE);
  if (!map) throw new Error(`no container titled "${MAP_TITLE}" in the handbook`);
  const byId = new Map(parts.map((p) => [p.id, p])), used = new Set();
  const placed = map.entries.filter((e) => byId.has(e.instanceId)).map((e) => ({ ...byId.get(e.instanceId), depth: e.depth, parent: byId.has(e.parentInstanceId) ? e.parentInstanceId : null }));
  const here = new Set(placed.map((p) => p.id));
  const rel = (key) => relations.filter((r) => r.relationType === NS + key && here.has(r.sourceId));
  const links = (key) => { const m = new Map(); for (const r of rel(key)) { m.set(r.sourceId, [...(m.get(r.sourceId) ?? []), r.targetId]); used.add(r.targetId); } return m; };
  const by = links('done-by'), reads = links('reads'), writes = links('writes');
  const turn = (containers.find((c) => c.title === JOURNEYS_TITLE)?.entries ?? []).map((e) => e.instanceId), last = (id) => (turn.includes(id) ? turn.indexOf(id) : turn.length);
  const strip = ({ by: _by, at: _at, ...rest }) => rest;
  return {
    parts: placed.map((p) => ({ ...strip(p), who: by.get(p.id) ?? [], reads: reads.get(p.id) ?? [], writes: writes.get(p.id) ?? [] })),
    edges: rel('flows-to').filter((r) => here.has(r.targetId)).map((r) => ({ from: r.sourceId, to: r.targetId, ...(r.notes ? { when: r.notes } : {}) })),
    elements: elements.filter((e) => used.has(e.id)).map(strip),
    flows: [...flows].sort((a, b) => last(a.id) - last(b.id)).map((f) => ({ ...strip(f), steps: (containers.find((c) => c.identity === f.id)?.entries ?? []).map((e) => e.instanceId).filter((id) => here.has(id)) })).filter((f) => f.steps.length),
    comments: relations.filter((r) => r.relationType === 'com.semanticops.comments/comments-on' && here.has(r.targetId)).flatMap((r) => comments.filter((c) => c.id === r.sourceId).map((c) => ({ part: r.targetId, text: c.comment_text, by: c.by?.name ?? c.by?.id, at: c.at }))),
    // handbook steps nobody has placed: the map says so instead of dropping them
    unplaced: parts.filter((p) => !here.has(p.id)).map((p) => p.title),
  };
}
