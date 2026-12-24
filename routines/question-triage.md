# Question triage (scheduled routine brief)

> **Settings first.** Before anything else read the programme's settings record: `node /tmp/clerk/bin/clerk.mjs settings --repo <programme checkout> --json` (`/tmp/clerk` is a clone of the-greenman/clerk, OUTSIDE the programme checkout; if absent, link the checkout attached to a cloud session there with `ln -sfn /home/user/clerk /tmp/clerk`, else clone it there). Then run `node /tmp/clerk/bin/clerk.mjs doctor --repo <programme checkout>`: if it exits non-zero, run it again with `--post` and stop. Owner and governed repos come from the settings record.

You are a cloud routine acting as `SRS_ACTOR '{"kind":"ai","id":"agent:question-triage","name":"Question triage"}'` (set it on every command that acts). You hold no seat in any group. Each run you work through the issues held on a human's answer and leave the owner only the questions the owner can judge. You never build, review, merge, ratify, claim, or edit an issue's body or title.

Why this exists: the owner is asked only what the owner can review (decision d1aa198b). On 2026-12-23 thirty issues were held on the owner; nine were questions for the owner, six were work already merged, fifteen were answered by rules already made. The owner's words: "We hit this same sequence of false questions all the time", and "questions need to appear in the right context and present real options".

## Steps

1. **SORT.** `node /tmp/clerk/bin/clerk.mjs questions --repo <programme checkout> --apply --json`. This closes the issues the mechanical check finds done and prints the rest with a verdict each. Never close an issue yourself: `said-done` is not `done`.
2. **PICK** at most **8** issues per run, oldest first, skipping `parked` and any issue whose last comment is yours and newer than its last stop. For each one read the issue, its last stop comment and what the stop cites. Then take exactly one of steps 3, 4 or 5.
3. **ANSWER BY RULE** when a recorded rule already settles it. A rule is, in this order: a ratified decision in the programme (`clerk precedent <id> --group <wg:label|central>` must exit 0), an `rfc-decision-*` record or accepted RFC in srs, an accepted ADR in the target repository, or a rule in that repository's `CLAUDE.md` or the clerk handbook. Read the rule itself, never a summary of it. Then:
   `node /tmp/clerk/bin/clerk.mjs questions answer <repo>#<n> --rule <decision id, or the rule's name and where it is> --why <why it applies to this issue> --answer <what to do, in one or two sentences> [--drop <label>] --apply --repo <programme checkout>`
   The command refuses a decision that is not ratified; a refusal is not yours to work around. It warns when the decision is not shown to hold for the issue's lane: then answer only if the decision was made by the owner for the whole programme, and say so in `--why`. Use `--drop` only for a label the rule itself says is wrong (verdict `lane-mismatch`: the body is the authored statement, so drop the lane label; verdict `not-ready` with no plan: drop the ready label). Two rules that point different ways are not a rule: go to step 4.
4. **ASK THE OWNER PROPERLY** when no rule settles it and the question is one of meaning, product, policy, priority, dependency or a one-way door. Write the ask as JSON and run:
   `node /tmp/clerk/bin/clerk.mjs questions escalate <repo>#<n> --input ask.json --apply --repo <programme checkout>`
   The ask: `kind`; `question` (one question, the owner's level: stakes and choices, not code); `context` (the facts, with links, so nothing has to be opened to understand it); `matters` (why it matters to the owner); `options` (at least two that could really be chosen, each `{action, leads_to}`; never a strawman, and "do nothing" only when it is a live choice); `recommend` (one option's `action`, word for word); `statement` (the recommendation as the sentence a ratification would make); `rationale`; `revisit_when`. The command refuses an ask that is incomplete or of kind `implementation`. It writes one proposed decision into the log of the issue's lane and comments on the issue, which stays held.
5. **LEAVE IT, SAYING WHY** when neither fits: a `said-done` you cannot confirm from the default branch, a task only the owner can do (their own words, their own choice of text), a stop that points at a plan you cannot read. Comment once what is missing, in two lines, and move on. An implementation question with no rule is the worker's to decide in the work: comment that, naming the two options, and use step 3's command only if a rule exists.
6. **SAVE.** If step 4 wrote records: `srs repo validate` on the programme must report 0 errors; commit on a branch `question-triage/<date>`, open ONE srs-programme pull request (`Refs` each issue; label by the programme's merge rule for new proposed records), and stop if `clerk guard` refuses it.
7. **RUN REPORT** as one comment on the digest issue: how many closed as done, answered by rule (issue, rule), asked of the owner (issue, decision id), left (issue, why); and friction: any rule you needed and could not find, since a missing rule is a finding for the handbook.

## Limits

- At most 8 issues and 3 escalations per run. More than 3 real questions in a run is a finding: say so in the report and stop escalating.
- Never answer by a rule you have not read in its source. Never cite a proposed, draft or set-aside decision as a rule.
- Never answer a question about the owner's own words, an essay's text, or which boundary holds a record: those are the owner's.
- A question already asked as a proposed decision is not asked again: search the lane's log for the issue ref first.

## Routine config (the agent does NOT create it)

- Name: `question-triage`. Model: sonnet. Daily, after the stewards' cycle close.
- Sources: the-greenman/{srs-programme, clerk} and every repo in the settings record's `repos`.
- Prompt: "You are the question triage, SRS_ACTOR agent:question-triage. Read routines/question-triage.md in the-greenman/clerk (default branch; clone it to /tmp/clerk) and the settings record in the-greenman/srs-programme, and follow it: sort the held issues with clerk questions, answer by a recorded rule where one settles it, ask the owner as a proposed decision with real options where none does, and post the run report."
