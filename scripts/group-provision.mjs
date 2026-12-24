#!/usr/bin/env node
// clerk group provision: finish a chartered group's "then, by hand" list (clerk#139). Dry run unless --apply.
//   node scripts/group-provision.mjs <wg:label> [--repo <programme>] [--epic <repo#n> | --create-epic <repo>] [--apply]
//        [--routine-id <seat>=<trig_id>]... [--json]
// Creates the wg: label in each governed repo, the epic (--create-epic), one standing-job record per seat (as SRS_ACTOR), and
// prints each seat's trigger body for the owner to create (never creates a trigger). --routine-id writes an id back onto the
// seat's record. exit 0 done / plan printed, 1 refused or failed, 2 usage
import { parseArgs } from 'node:util';
import { provision } from '../lib/adapters/provision.mjs';

let a;
try { a = parseArgs({ allowPositionals: true, options: { repo: { type: 'string', default: process.cwd() }, epic: { type: 'string' }, 'create-epic': { type: 'string' }, apply: { type: 'boolean' },
  'routine-id': { type: 'string', multiple: true }, json: { type: 'boolean' } } }); } catch (e) { console.error(`clerk group provision: ${e.message}`); process.exit(2); }
const label = a.positionals[0];
if (!label?.startsWith('wg:')) { console.error('usage: clerk group-provision <wg:label> [--epic <repo#n> | --create-epic <repo>] [--apply] [--routine-id <seat>=<trig_id>]... [--json]'); process.exit(2); }
try {
  const ids = Object.fromEntries((a.values['routine-id'] ?? []).map((x) => { const [s, ...r] = x.split('='); if (!/^trig_\w+$/.test(r.join('='))) throw new Error(`--routine-id wants <seat>=trig_..., got "${x}"`); return [s, r.join('=')]; }));
  const r = provision(a.values.repo, label, { epic: a.values.epic, createEpic: a.values['create-epic'], routineIds: ids }, { apply: a.values.apply });
  if (a.values.json) console.log(JSON.stringify(r, null, 2));
  else {
    const { plan } = r, ok = a.values.apply ? 'DID  ' : 'WOULD';
    for (const l of plan.labels) console.log(`${ok} create label ${l.name} in ${l.repo}`);
    if (plan.epic?.existing) console.log(`epic: ${plan.epic.existing} (existing)`); else if (plan.epic) console.log(`${ok} create epic "${plan.epic.title}" in ${plan.epic.repo}${r.epicRef ? ` -> ${r.epicRef}` : ''}`);
    for (const j of plan.jobs) console.log(`${ok} write standing-job "${j.fieldValues.title}" (${j.fieldValues.brief_path})${r.jobIds?.[j.seat] ? ` -> ${r.jobIds[j.seat]}` : ''}`);
    for (const w of r.routineWrites ?? []) console.log(`${w.preview ? 'WOULD' : 'DID  '} write routine_id ${w.routineId} written on ${w.jobId}`);
    for (const t of plan.triggers) console.log(`\nTrigger for ${t.seat} (${t.existing ? `record ${t.jobId}${t.routineId ? `, routine ${t.routineId}` : ', no routine_id yet'}` : 'new record'}):\n  name: ${t.name}\n  cron: ${t.cron} (UTC)\n  actor: ${t.actor}\n  prompt: ${t.prompt}`);
    console.log(`\nAttach these repos to every trigger (clerk routines --check flags sources-missing): ${plan.sources.join(', ')}`);
    for (const n of plan.notes) console.log(`NOTE  ${n}`);
    console.log(a.values.apply ? '\nAfter creating the triggers run: clerk group-provision ' + label + ' --routine-id <seat>=<trig_id> --apply, then clerk routines --check.' : '\n(dry run: add --apply to write)');
  }
} catch (e) { console.error(e.message.startsWith('clerk group provision') ? e.message : 'clerk group provision: ' + e.message); process.exit(1); }
