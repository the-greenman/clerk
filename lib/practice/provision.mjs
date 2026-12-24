// Provisioning a chartered working group (clerk#139): pure. A group in force + what already exists -> the writes that finish
// the "then, by hand" list after ratification: the wg: label in each governed repo, the group's epic, one standing-job record
// per seat, and each seat's trigger body for the owner to create. adapters/provision.mjs performs it. Trigger creation stays
// with the owner (docs/routines.md): the plan only prints the body.
const SEATS = {
  builder: { brief: 'routines/wg-builder.md', cron: '0 0 * * *', when: 'nightly (the brief also runs on ready-issue and PR-merge events)',
    description: (g) => `Execute lane issues labelled ${g.label} that cite the ruling they execute, in scope, within budget.`,
    done: (g) => `At most 3 PRs opened this run; delegated merges this cycle plus open delegated group PRs is under ${g.budget}; nothing is opened while the group is paused.`, size: 'At most 3 PRs per run',
    task: 'build the group\'s ready issues, one at a time, and never review your own PRs' },
  reviewer: { brief: 'routines/wg-reviewer.md', cron: '0 23 * * *', when: 'nightly, before the Build job',
    description: (g) => `Review open ${g.label} PRs built by an earlier run: run the gates, list findings, post the quorum comment, then add gate:auto-merge.`,
    done: (g) => `Every open group PR built by an earlier run has a quorum comment or a findings comment (no open ${g.label} PR without either).`, size: 'Up to 3 PRs per run',
    task: 'review the group\'s open PRs built by an earlier run, in a fresh context' },
  steward: { brief: 'routines/wg-steward.md', when: (g) => `Daily ${g.cycleClose} UTC (the cycle close; the owner can amend the rhythm)`,
    cron: (g) => { const [h, m] = g.cycleClose.split(':').map(Number); return `${m} ${h} * * *`; },
    description: (g) => `Gather the ${g.title} cycle (previous close to this close), escalate stops and over-budget items as proposed decisions, write the run-report and post it on the report issue.`,
    done: (g) => `A run-report record exists for the cycle and the same report is a comment on the report issue starting with the wg-report marker line for ${g.label}.`, size: '1 run-report plus escalations',
    task: 'close the cycle, record the in-mandate decisions and escalations, and post the cycle report' },
  analyst: { brief: 'routines/wg-analyst.md', cron: '0 12 * * *', when: 'Daily 12:00 UTC check; acts only when the latest cycle report forecasts \'Queue running dry\'',
    description: (g) => `Find ruling-backed work and file it as ready ${g.label} issues, without needing a new ruling.`,
    done: () => 'The ready group queue holds at least one to two cycles of ruling-backed work, or the sources are exhausted and that is reported', size: 'At most 12 new issues per run',
    task: 'keep the group\'s queue fed with ruling-backed issues' },
};

const val = (x, g) => (typeof x === 'function' ? x(g) : x);
const short = (g) => g.title.replace(/^WG /, '');
const fail = (m) => { throw new Error('clerk group provision: ' + m); };

// The title and trigger name for a seat's standing job, e.g. "Build Agent-supported editor group issues".
const TITLES = { builder: (n) => `Build ${n} group issues`, reviewer: (n) => `Review ${n} group PRs`, steward: (n) => `Close the ${n} cycle and report`, analyst: (n) => `Keep the ${n} queue fed` };
const jobTitle = (g, seat) => TITLES[seat](short(g));

// The thin prompt (docs/routines.md): names the seat, the actor, the brief and the settings record; the rules stay in the brief.
export function triggerPrompt(g, seat, actor, name = `${g.title} ${seat}`) {
  const s = SEATS[seat];
  return `You are the ${seat[0].toUpperCase() + seat.slice(1)} of the ${g.title} working group (${g.label}), running as SRS_ACTOR '${JSON.stringify({ kind: 'ai', id: actor, name })}'. Read ${s.brief} in the-greenman/clerk (default branch) and the settings record in the programme repo; follow the brief for ${g.label}: ${s.task}. If the group is not inForce (clerk groups --json), say so and stop.`;
}

// g: a group from groupsFrom (must be inForce). have: {labels: {repo: [name]}, jobs: [{id, title, brief, routine_id, description}]}.
// opts: {epic?: 'repo#n' (existing), createEpic?: repo (create it there), reportIssue}. -> {labels, epic, jobs, triggers, notes}
export function planProvision(g, have, opts = {}) {
  if (!g.inForce) fail(`${g.label} is not in force (no ratified "Charter: ${g.title}" decision with a delegates edge to its role); ratify it first`);
  if (opts.epic && opts.createEpic) fail('--epic and --create-epic are alternatives');
  if (opts.epic && !/^[\w.-]+#\d+$/.test(opts.epic)) fail(`--epic must look like repo#n, got "${opts.epic}"`);
  if (opts.createEpic && !g.repos.includes(opts.createEpic)) fail(`--create-epic ${opts.createEpic} is not one of the group's repos (${g.repos.join(', ')})`);
  const seats = [...new Set(g.members.map((m) => m.role))].filter((s) => SEATS[s]);
  const members = Object.fromEntries(g.members.map((m) => [m.role, m.actor]));
  const unknown = [...new Set(g.members.map((m) => m.role))].filter((s) => s && !SEATS[s]);
  const notes = [];
  if (unknown.length) notes.push(`no standing-job template for seat(s) ${unknown.join(', ')}: write those by hand`);
  const labels = g.repos.filter((r) => !(have.labels?.[r] ?? []).includes(g.label)).map((repo) => ({ repo, name: g.label, description: `${g.title} working group: work the group builds, reviews and merges under its charter` }));
  const epic = opts.epic ? { existing: opts.epic } : opts.createEpic ? { repo: opts.createEpic, title: `${g.title}: epic`,
    body: `The epic of the ${g.title} working group (${g.label}), created by \`clerk group provision\`. Work the group takes carries the \`${g.label}\` label. Cycle reports go to ${opts.reportIssue ?? 'the programme report issue'}.` } : null;
  if (opts.createEpic) notes.push('--create-epic opens a new issue on every --apply: on a rerun pass --epic <repo#n> instead');
  if (!epic) notes.push(`no epic named: pass --epic <repo#n> or --create-epic <repo> (clerk charter --epic needs it first)`);
  const jobs = [], triggers = [];
  for (const seat of seats) {
    const s = SEATS[seat], title = jobTitle(g, seat), actor = members[seat];
    if (!actor) { notes.push(`seat ${seat} has no agent record in the group: charter it before provisioning`); continue; }
    const mine = (have.jobs ?? []).find((j) => j.brief === s.brief && (j.title === title || (j.description ?? '').includes(g.label) || (j.description ?? '').includes(g.title)));
    const fv = { title, description: s.description(g), done_when: s.done(g), trigger: val(s.when, g), size: s.size, brief_path: s.brief };
    if (!mine) jobs.push({ seat, fieldValues: fv });
    triggers.push({ seat, actor, name: title, cron: val(s.cron, g), prompt: triggerPrompt(g, seat, actor, g.members.find((m) => m.actor === actor)?.name), jobId: mine?.id ?? null, routineId: mine?.routine_id ?? null, existing: Boolean(mine) });
  }
  return { labels, epic, jobs, triggers, notes };
}
