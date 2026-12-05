// Reads what lib/practice/precedent.mjs needs from the programme repo through the srs CLI (clerk#63). Read-only.
import { srsCli, srs } from './cli.mjs';
import { loadGroups, loadCentralGroup } from './groups.mjs';
import { OWNER_LOG } from '../practice/roles.mjs';
import { toLog } from '../practice/precedent.mjs';

const rows = (p) => p.records ?? p.instances ?? [];

export function loadPrecedent(repo, cli = srsCli(repo)) {
  const S = (a) => srs(cli, repo, a), rel = (t) => S(['relation', 'list', '--type', 'com.mudemocracy.argument/' + t]).relations ?? [];
  const withinBoundary = rel('within-boundary'), narrows = rel('narrows');
  const containers = S(['container', 'list']).containers;
  const groups = loadGroups(repo, cli), owner = containers.find((c) => c.title === OWNER_LOG);
  const logIds = [owner?.containerId, ...groups.map((g) => g.logId)].filter(Boolean);
  const logs = logIds.map((id) => {
    const c = S(['container', 'get', id]).container, log = toLog(c);
    // a log may be linked to its boundary through its identity record (the central log): containers are never relation ends
    const via = c.identityInstanceId && withinBoundary.find((r) => r.sourceId === c.identityInstanceId);
    return via ? { ...log, boundaryId: via.targetId } : log;
  });
  const decisions = rows(S(['record', 'list', '--type', 'governance/decision'])).map((r) => r.instanceId);
  const affirmedId = containers.find((c) => c.title === 'Affirmed')?.containerId;
  const affirmed = new Set(affirmedId ? toLog(S(['container', 'get', affirmedId]).container).members : []);
  return { logs, withinBoundary, narrows, decisions, affirmed, groups, ownerLogId: owner?.containerId };
}

// The log id a group name addresses: a chartered group's label, or `central` for the owner's log.
export const groupLogId = (p, name) => (name === 'central' ? p.ownerLogId : p.groups.find((g) => g.label === name)?.logId);
