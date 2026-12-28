// Flow stops per flow-map stage (clerk#237, decision fbba3d5e): every `flow-stop` finding `evidences` the exercise of the stage
// where work stopped. Pure: the adapter reads the records; nothing here touches I/O or the clock.
//   stages    [{id, label}] in the flow map's order (the order given is the order kept)
//   findings  [{id, title, date, lines}]   date: ISO creation date; lines: its evidence lines
//   evidences [{from, to, toLabel}]        every `evidences` edge; `problems` is a Set of the problem ids a cause may be
export function stopsByStage({ stages = [], findings = [], evidences = [], problems = new Set() }) {
  const byStage = new Map(stages.map((s) => [s.id, { ...s, count: 0, latest: null, causes: new Map(), findings: [] }]));
  const unplaced = [];
  for (const f of findings) {
    const edges = evidences.filter((e) => e.from === f.id);
    const hit = edges.map((e) => byStage.get(e.to)).filter(Boolean);
    // a cause is a problem; a suggestion and its affirmed fork share a label, so one cause counts once per finding
    const causes = [...new Map(edges.filter((e) => problems.has(e.to)).map((e) => [e.toLabel, { id: e.to, label: e.toLabel }])).values()];
    if (!hit.length) { unplaced.push({ id: f.id, title: f.title, date: f.date ?? null }); continue; }
    for (const s of hit) { // a finding that evidences two stages counts at both
      s.count++; s.findings.push(f.id);
      if (f.date && (!s.latest || f.date > s.latest)) s.latest = f.date;
      for (const c of causes) { const x = s.causes.get(c.label) ?? { ...c, lines: 0, findings: 0 }; x.lines += f.lines ?? 0; x.findings++; s.causes.set(c.label, x); }
    }
  }
  const out = [...byStage.values()].map(({ causes, findings: fs, ...s }) => ({ ...s, findings: fs.length,
    causes: [...causes.values()].sort((a, b) => b.lines - a.lines || b.findings - a.findings || a.label.localeCompare(b.label)) }));
  return { stages: out, unplaced: unplaced.sort((a, b) => String(b.date).localeCompare(String(a.date))), total: findings.length };
}

const day = (iso) => (iso ? String(iso).slice(0, 10) : '-');
// Plain text for `clerk flow --stops`: one line per stage with stops, then its three heaviest causes; the stages with none are counted, not listed.
export function renderStops({ stages, unplaced, total }, top = 3) {
  const hit = stages.filter((s) => s.count), quiet = stages.length - hit.length;
  const lines = [`${total} flow-stop finding${total === 1 ? '' : 's'}: ${total - unplaced.length} placed at a stage, ${unplaced.length} unplaced`];
  for (const s of hit) {
    lines.push(`${s.label}: ${s.count} stop${s.count === 1 ? '' : 's'}, latest ${day(s.latest)}`);
    for (const c of s.causes.slice(0, top)) lines.push(`  - ${c.label} (${c.lines} evidence line${c.lines === 1 ? '' : 's'}, ${c.findings} finding${c.findings === 1 ? '' : 's'})`);
  }
  if (quiet) lines.push(`${quiet} stage${quiet === 1 ? '' : 's'} with no stops`);
  for (const u of unplaced) lines.push(`unplaced: ${u.title} (${day(u.date)})`);
  return lines.join('\n');
}

// Desk lines: Running fine gets one line per stage that has stops; Needs you gets the unplaced ones.
export function stopsDeskLines({ stages = [], unplaced = [] } = {}) {
  return { fine: stages.filter((s) => s.count).map((s) => `- Flow stops, ${s.label}: ${s.count} (latest ${day(s.latest)}${s.causes[0] ? `; most evidenced: ${s.causes[0].label}` : ''}).`), unplaced };
}
