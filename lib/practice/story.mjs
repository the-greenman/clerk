// Vignettes: the owner's words kept verbatim as Tier-0 notes, grouped by conversation and topic (clerk#199).
// Pure: no I/O. The adapter (lib/adapters/story.mjs) writes through the pinned srs CLI. There is no affirm here:
// affirmation is the affirmation editor's layer (srs-web#617).

export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// The note payload for `srs note create`. `text` is kept byte for byte.
export function vignetteFrom({ title, date, text, topics = [], agent = 'agent:claude-code', who = 'The owner' }) {
  if (!title?.trim()) throw new Error('a vignette needs a title');
  if (!DATE.test(date ?? '')) throw new Error(`a vignette needs a date YYYY-MM-DD, got "${date}"`);
  if (typeof text !== 'string' || !text.trim()) throw new Error('a vignette needs the owner\'s words');
  const tags = ['narrative', 'vignette', ...[...new Set(topics.map(slug).filter(Boolean))].map((t) => `topic:${t}`)];
  return {
    title: `${title.trim()} (${date})`,
    tags,
    sections: [
      { name: 'narrative', label: 'Narrative', content: text },
      { name: 'source', label: 'Source', content: `${who}, in conversation with ${agent}, ${date}; recorded verbatim.` },
    ],
  };
}

// The identity note and the container for a new conversation (the shape the Method editor's Conversations view reads).
export function conversationFrom({ title, date, summary = '', topics = [] }) {
  if (!title?.trim()) throw new Error('a conversation needs a title');
  if (!DATE.test(date ?? '')) throw new Error(`a conversation needs a date YYYY-MM-DD, got "${date}"`);
  return {
    identity: {
      title: `Conversation ${date}: ${title.trim()}`,
      tags: ['conversation', ...[...new Set(topics.map(slug).filter(Boolean))].map((t) => `topic:${t}`)],
      sections: [{ name: 'summary', label: 'Summary', content: summary || title.trim() }],
    },
    container: (identityInstanceId) => ({ title: `${date} · ${title.trim()}`, description: summary || `Topics: ${topics.join(', ')}`, identityInstanceId }),
  };
}

export const isVignette = (n) => (n.tags ?? []).includes('vignette');
export const topicsOf = (n) => (n.tags ?? []).filter((t) => t.startsWith('topic:')).map((t) => t.slice(6));

// Vignettes of one container, in its outline order. members: ordered instance ids; notes: id -> note.
export function byConversation(members, notes) {
  return members.map((id) => notes.get(id)).filter((n) => n && isVignette(n));
}

// Vignettes carrying a topic, oldest first by the date in the title.
export function byTopic(notes, topic) {
  const t = slug(topic), dateOf = (n) => /\((\d{4}-\d{2}-\d{2})\)\s*$/.exec(n.title ?? '')?.[1] ?? '';
  return [...notes].filter((n) => isVignette(n) && topicsOf(n).includes(t)).sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.title.localeCompare(b.title));
}

// Relations that derive from a vignette: records pointing at it with derived-from or evidences.
export const derivedFrom = (relations, id) => relations.filter((r) => r.targetId === id && /(^|\/)(derived-from|evidences)$/.test(r.relationType ?? r.type ?? '')).map((r) => r.sourceId);
