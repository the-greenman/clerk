// Reads the flow-stop findings, the flow map's stage exercises and the `evidences` edges (clerk#237). No judgement: practice/stops.mjs groups them.
import { srs } from './cli.mjs';

const MAP_TITLE = /^The archetypal flow: a fractal map/; // the flow map container (srs-programme 165f3a6e), found by title so no id is hard-coded
const STAGE = /^(\d+)\.\s+(.+?):/; // "7. Review and land: what we tried and where we went too far"; the label keeps "N. Name"
const rows = (p) => p.records ?? p.instances ?? [];

export function gatherStops(cli, repo) {
  const S = (a) => srs(cli, repo, a);
  const map = S(['container', 'list']).containers.find((c) => MAP_TITLE.test(c.title));
  if (!map) throw new Error('no container titled "The archetypal flow: a fractal map ..." (the flow map)');
  const members = new Set(S(['container', 'get', map.containerId]).container.memberInstanceIds.map((m) => m.instanceId));
  const stages = rows(S(['record', 'list', '--type', 'governance/exercise'])).filter((r) => members.has(r.instanceId))
    .map((r) => ({ n: Number(STAGE.exec(r.displayLabel ?? '')?.[1]), id: r.instanceId, label: r.displayLabel.replace(STAGE, (_, n, name) => `${n}. ${name}`).replace(/ what we tried.*$/, '') }))
    .filter((s) => s.n).sort((a, b) => a.n - b.n).map(({ id, label }) => ({ id, label }));
  const findings = rows(S(['record', 'list', '--type', 'com.semanticops.programme/finding'])).filter((r) => (r.record?.tags ?? []).includes('flow-stop'))
    .map((r) => ({ id: r.instanceId, title: r.displayLabel ?? r.record?.fieldValues?.title, date: r.record?.createdAt, lines: (r.record?.fieldValues?.evidence ?? []).length }));
  const ids = new Set(findings.map((f) => f.id));
  const evidences = S(['relation', 'list', '--type', 'evidences']).relations.filter((e) => ids.has(e.sourceId)).map((e) => ({ from: e.sourceId, to: e.targetId, toLabel: e.targetLabel }));
  const problems = new Set(rows(S(['record', 'list', '--type', 'com.semanticops.method/problem'])).map((r) => r.instanceId));
  return { stages, findings, evidences, problems };
}
