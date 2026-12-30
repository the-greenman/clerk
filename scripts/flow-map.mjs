#!/usr/bin/env node
// flow-map: the whole development flow as one zoomable page, drawn from the handbook's records and nothing else.
//   clerk flow-map [--out <dir>]   write index.html and flow.json (default dist/flow-map); serve the folder to read it
// The map is the container "The development flow": its outline is the zoom (a phase, its steps, a step's moves).
// Each `flow` record is the identity of a container that walks those parts in order.
import { parseArgs } from 'node:util';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { srs, srsCli } from '../lib/adapters/cli.mjs';
import { flowMap } from '../lib/practice/flow-map.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), REPO = join(ROOT, 'handbook'), NS = 'com.semanticops.handbook';
let out;
try { out = parseArgs({ options: { out: { type: 'string' } } }).values.out ?? join(ROOT, 'dist', 'flow-map'); }
catch (e) { console.error(`clerk flow-map: ${e.message}`); process.exit(2); }
try {
  const cli = srsCli(ROOT), read = (...args) => srs(cli, REPO, args);
  const records = (type) => read('record', 'list', '--type', type).records.map((r) => ({ id: r.instanceId, by: r.record.createdBy, at: r.record.createdAt, ...r.record.fieldValues }));
  const containers = read('container', 'list').containers.map((c) => {
    const o = read('container', 'members', 'outline', c.containerId);
    return { title: c.title, identity: o.identityInstanceId, entries: o.entries };
  });
  // `relation list` leaves the notes out, and the notes are the conditions on the arrows
  const relations = read('relation', 'list').relations.map((r) => (r.relationType === `${NS}/flows-to` ? { ...r, notes: read('relation', 'get', r.relationId).relation.notes } : r));
  const map = flowMap({ parts: records(`${NS}/flow-step`), elements: records(`${NS}/element`), flows: records(`${NS}/flow`), comments: records('com.semanticops.comments/comment'), containers, relations });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'flow.json'), JSON.stringify(map, null, 1));
  copyFileSync(join(ROOT, 'templates', 'flow-map', 'index.html'), join(out, 'index.html'));
  console.log(`wrote ${out}: ${map.parts.length} parts, ${map.flows.length} flows, ${map.elements.length} elements, ${map.edges.length} arrows`);
  if (map.unplaced.length) console.log(`not on the map (add them to its container): ${map.unplaced.join('; ')}`);
} catch (e) { console.error(`clerk flow-map: ${e.message}`); process.exit(1); }
