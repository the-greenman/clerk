# Stopping on an issue (shared by the worker briefs)

The owner is asked only what the owner can review (decision d1aa198b, clerk#329). `needs-input` puts an issue on the owner's agenda, so it is for a question the owner can judge from the comment alone, and for nothing else. On 2026-12-23, of thirty issues held this way, nine were such questions.

Before you add `needs-input`, go down this list and take the first that fits.

1. **The work is already done.** A merged change did it and you found nothing left. Comment `landed_as: nothing: already done by <repo>#<PR> (merged)`, saying what you checked on the default branch. Add `needs-input`: the question triage confirms the claim and closes the issue. Never close it yourself.
2. **A recorded rule answers it.** A ratified programme decision (`clerk precedent <id> --group <wg:label|central>` exits 0), an `rfc-decision-*` record or accepted RFC in srs, an accepted ADR in the target repository, or a rule in its `CLAUDE.md` or the clerk handbook. Read the rule itself, follow it, and name it in the PR body. This is not a stop.
3. **It is an implementation question and no rule answers it.** It is yours to decide. Take the smaller, more reversible option, and say in the PR body what you chose, what you rejected and why. The reviewer can object there. This is not a stop.
4. **The issue is not workable as written.** It carries the ready label with no plan, its body and its lane label disagree, or it depends on work that has not landed. Comment `landed_as: nothing: not workable: <what is missing, and the issue or PR it waits on>`. Add `needs-input`. This is a statement, not a question: do not invent options for it.
5. **It is a question of meaning, product, policy, priority, a dependency between groups, or a one-way door.** Only now do you stop on the owner, with a comment in exactly this form, then add `needs-input`:

   ```
   landed_as: nothing: needs owner
   Kind: <meaning | product | policy | priority | dependency | one-way-door>
   Question: <one question, at the owner's level: stakes and choices, not code. It ends in a question mark.>
   Context: <the facts needed to judge it, with links, so nothing has to be opened to understand it>
   Options:
   A. <an action that could really be chosen>. Leads to: <what follows from it>
   B. <another>. Leads to: <what follows from it>
   Recommendation: <A or B, and why>
   Rules read: <the decisions, RFCs or ADRs you read and why none settles it>
   ```

Never under any of these:

- Never add `needs-input` because a claim was refused, a group is paused, a budget is full or a gate is red. Those are states the clerk already shows; say so in the run report and exit.
- Never ask a question with one option, or with a second option nobody would choose.
- Never ask the owner to choose between two implementations. If you cannot decide under point 3, the issue is not workable as written: use point 4 and say what a plan would need to settle.

A stop keeps your claim, so that nothing re-feeds the issue while it is held.
