// Vignettes through the pinned srs CLI (clerk#199). Writes: note create, container members add. No affirm.
import { srsCli, srs } from './cli.mjs';
import { vignetteFrom, conversationFrom, byConversation, byTopic, derivedFrom } from '../practice/story.mjs';

const NARRATIVE = 'Narrative explorations';

const resolveContainer = (cli, repo, ref) => {
  const hits = srs(cli, repo, ['container', 'list']).containers.filter((c) => c.containerId === ref || c.containerId.startsWith(ref));
  if (hits.length !== 1) throw new Error(`container "${ref}": ${hits.length ? 'ambiguous' : 'not found'}`);
  return hits[0].containerId;
};
const narrativeId = (cli, repo, flag) => flag ? resolveContainer(cli, repo, flag) : (srs(cli, repo, ['container', 'list']).containers.find((c) => c.title === NARRATIVE) ?? (() => { throw new Error(`no "${NARRATIVE}" container: pass --container`); })()).containerId;
const noteId = (p) => p.note?.instanceId ?? p.instanceId;

// Capture: the note, then membership of the conversation and of Narrative explorations.
export function capture(repo, { conversation, title, date, text, topics, container, agent = process.env.SRS_ACTOR ? JSON.parse(process.env.SRS_ACTOR).id : undefined }, cli = srsCli(repo)) {
  const conv = resolveContainer(cli, repo, conversation), narr = narrativeId(cli, repo, container), payload = vignetteFrom({ title, date, text, topics, agent });
  const id = noteId(srs(cli, repo, ['note', 'create'], payload));
  srs(cli, repo, ['container', 'members', 'add', conv, id]);
  srs(cli, repo, ['container', 'members', 'add', narr, id]);
  return { id, conversation: conv };
}

export function newConversation(repo, { title, date, summary, topics, container }, cli = srsCli(repo)) {
  const c = conversationFrom({ title, date, summary, topics }), narr = narrativeId(cli, repo, container);
  const identity = noteId(srs(cli, repo, ['note', 'create'], c.identity));
  // The identity must be a member before the container may name it: create bare, add the note, then name it.
  const { identityInstanceId: _unset, ...bare } = c.container(identity);
  const made = srs(cli, repo, ['container', 'create'], bare);
  const cid = made.container?.containerId ?? made.containerId;
  srs(cli, repo, ['container', 'members', 'add', cid, identity]);
  srs(cli, repo, ['container', 'update', cid], { identityInstanceId: identity });
  srs(cli, repo, ['container', 'members', 'add', narr, identity]);
  return { id: cid, identity };
}

const loadNote = (cli, repo, id) => { try { return { ...srs(cli, repo, ['note', 'get', id]).note, id }; } catch { return null; } }; // a member that is not a note is skipped

export function list(repo, { conversation, topic, container }, cli = srsCli(repo)) {
  if (conversation) {
    const c = srs(cli, repo, ['container', 'get', resolveContainer(cli, repo, conversation)]).container;
    const ids = c.memberInstanceIds.map((m) => m.instanceId ?? m), notes = new Map(ids.map((id) => [id, loadNote(cli, repo, id)]));
    return byConversation(ids, notes);
  }
  const ids = srs(cli, repo, ['note', 'list', '--tag', `topic:${topic}`]).notes.map((n) => n.instanceId);
  return byTopic(ids.map((id) => loadNote(cli, repo, id)).filter(Boolean), topic);
}

export function derived(repo, id, cli = srsCli(repo)) {
  return derivedFrom(srs(cli, repo, ['relation', 'list']).relations ?? [], id);
}
