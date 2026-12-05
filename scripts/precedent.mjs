#!/usr/bin/env node
// precedent: does a group's own log, or a log of a boundary it narrows from, hold the decision it cites? (clerk#63)
//   node scripts/precedent.mjs <decision id|RFC-n> --group <wg:label|central> [--repo <programme path>] [--json]
// Exit 0 covered (or an external RFC/ADR id, not checked), 2 not covered (an escalation), 1 bad input. Read-only; warns only until the
// boundary chain is affirmed (`provisional`).
import { loadPrecedent, groupLogId } from "../lib/adapters/precedent.mjs";
import { covers } from "../lib/practice/precedent.mjs";
import { repoRoot } from "./lib/repo-arg.mjs";

const args = process.argv.slice(2), at = args.indexOf("--group");
const cited = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--group" && args[i - 1] !== "--repo");
const group = at >= 0 ? args[at + 1] : undefined;
if (!cited || !group) { console.error("usage: clerk precedent <decision id> --group <wg:label|central> [--repo <programme>] [--json]"); process.exit(1); }
try {
  const p = loadPrecedent(repoRoot()), logId = groupLogId(p, group);
  if (!logId) { console.error(`clerk precedent: no group "${group}"`); process.exit(1); }
  const r = covers({ groupLogId: logId, cited, logs: p.logs, withinBoundary: p.withinBoundary, narrows: p.narrows, affirmed: p.affirmed, decisionIds: new Set(p.decisions) });
  if (args.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else console.log(`${r.covered ? (r.checked ? "covered" : "not checked") : "not covered: escalate"}${r.provisional ? " (provisional: a boundary on the path is not affirmed)" : ""}: ${r.why}`);
  process.exit(r.covered ? 0 : 2);
} catch (e) { console.error("clerk precedent: " + e.message); process.exit(1); }
