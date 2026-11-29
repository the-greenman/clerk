// The one reader for relation rows in an srs payload. Pure: no I/O, so every caller of the srs CLI can share it.
// srs-rust#1701 (v0.1.0-build.705) renamed a relation summary's endpoints from sourceId/targetId to
// sourceInstanceId/targetInstanceId (`relation list`, and every other payload that carries summaries under `relations`).
// The clerk reads `sourceId`/`targetId` everywhere, so both spellings are mapped to that one shape here; an engine on
// either side of the rename gives the same rows. Drop the old spelling once no pin is below build.705.
const row = (r) => {
  if (!r || typeof r !== 'object' || Array.isArray(r) || (r.sourceInstanceId === undefined && r.targetInstanceId === undefined)) return r;
  const { sourceInstanceId, targetInstanceId, ...rest } = r;
  return { ...rest, sourceId: r.sourceId ?? sourceInstanceId, targetId: r.targetId ?? targetInstanceId };
};

// payload (the `payload` of any srs CLI answer) -> the same payload, its `relations` rows in the clerk's shape.
export function readPayload(payload) {
  return Array.isArray(payload?.relations) ? { ...payload, relations: payload.relations.map(row) } : payload;
}
