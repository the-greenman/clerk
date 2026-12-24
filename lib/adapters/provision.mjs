// Performs a provisioning plan (lib/practice/provision.mjs): GitHub labels and epic through github.mjs, standing-job records through the srs CLI as SRS_ACTOR.
import { srsCli, srs } from './cli.mjs';
import { list, createLabel, createIssue } from './github.mjs';
import { loadSettings } from './settings.mjs';
import { loadGroups } from './groups.mjs';
import { planProvision } from '../practice/provision.mjs';

const JOB_TYPE = 'com.mudemocracy.stewardship/standing-job';
const rows = (p) => p.records ?? p.instances ?? [];

export function provision(repo, label, { epic, createEpic, routineIds = {} } = {}, { apply = false } = {}) {
  const cli = srsCli(repo), st = loadSettings(repo, cli);
  const g = loadGroups(repo, cli).find((x) => x.label === label) ?? (() => { throw new Error(`no chartered group labelled ${label}`); })();
  const O = st.githubOwner;
  const labels = Object.fromEntries(g.repos.map((r) => [r, list(`repos/${O}/${r}/labels?per_page=100`).map((l) => l.name)]));
  const jobs = rows(srs(cli, repo, ['record', 'list', '--type', JOB_TYPE])).map((r) => ({ id: r.instanceId, ...r.record.fieldValues, brief: r.record.fieldValues.brief_path }));
  const plan = planProvision(g, { labels, jobs }, { epic, createEpic, reportIssue: st.reportIssue });
  plan.sources = ['clerk', ...st.repos];
  for (const s of Object.keys(routineIds)) if (!plan.triggers.some((t) => t.seat === s)) throw new Error(`--routine-id ${s}: the group has no such seat`);
  if (!JSON.parse(process.env.SRS_ACTOR ?? 'null')?.id && apply) throw new Error('SRS_ACTOR is not set: records would carry no provenance');
  for (const [s, rid] of Object.entries(routineIds)) { const t = plan.triggers.find((x) => x.seat === s); if (t.routineId && t.routineId !== rid) throw new Error(`--routine-id ${s}: its record already names ${t.routineId}`); }
  if (!apply) return { plan, routineWrites: Object.entries(routineIds).map(([s, rid]) => ({ jobId: plan.triggers.find((x) => x.seat === s).jobId ?? '(new record)', routineId: rid, preview: true })) };
  const out = { plan, jobIds: {}, routineWrites: [] };
  for (const l of plan.labels) createLabel(`${O}/${l.repo}`, l.name, l.description);
  if (plan.epic?.repo) { const i = createIssue(`${O}/${plan.epic.repo}`, plan.epic.title, plan.epic.body); out.epicRef = `${plan.epic.repo}#${i.number}`; }
  for (const j of plan.jobs) {
    const p = srs(cli, repo, ['record', 'create', '--container', g.logId, '--type', JOB_TYPE], { fieldValues: j.fieldValues });
    out.jobIds[j.seat] = (p.record ?? p.instance ?? p).instanceId;
  }
  for (const t of plan.triggers) {
    const id = t.jobId ?? out.jobIds[t.seat], rid = routineIds[t.seat];
    if (!rid || !id) continue;
    const cur = srs(cli, repo, ['record', 'get', id]).record;
    srs(cli, repo, ['record', 'update', id], { fieldValues: { ...cur.fieldValues, routine_id: rid } });
    out.routineWrites.push({ jobId: id, routineId: rid });
  }
  return out;
}
