#!/usr/bin/env node
// questions: the mechanical triage of every open issue held on a human's answer (needs-input), oldest first. Most are a
// worker's stop, not a question for the owner; this sorts them with no judgement (lib/practice/questions.mjs).
//   clerk questions [--repo <programme path>] [--json] [--apply]     --apply closes the ones found done, with a note
import { loadSettings } from "../lib/adapters/settings.mjs";
import { loadWorkflow } from "../lib/adapters/workflow.mjs";
import { loadOwnerAsks } from "../lib/adapters/agenda.mjs";
import { closeDone } from "../lib/adapters/questions.mjs";
import { VERDICTS } from "../lib/practice/questions.mjs";
import { repoRoot } from "./lib/repo-arg.mjs";

try {
  const repo = repoRoot(), st = loadSettings(repo), apply = process.argv.includes("--apply");
  const { questions, unread } = loadOwnerAsks(st.githubOwner, st.repos, loadWorkflow(repo), { prs: false });
  const rows = questions.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((q) => ({ ...q, closed: false }));
  for (const q of rows) if (apply && q.triage?.verdict === "done") { closeDone(st.githubOwner, q); q.closed = true; }
  if (process.argv.includes("--json")) console.log(JSON.stringify({ at: new Date().toISOString(), unread, questions: rows }, null, 2));
  else {
    for (const [v, label] of [...Object.entries(VERDICTS), ["", "Not read"]]) {
      const of = rows.filter((q) => (q.triage?.verdict ?? "") === v);
      if (!of.length) continue;
      console.log(`\n${label}: ${of.length}`);
      for (const q of of) console.log(`  ${`${q.repo}#${q.number}`.padEnd(22)} ${String(q.title).slice(0, 80)}${q.closed ? "  [closed]" : ""}\n${" ".repeat(25)}${v === "question" ? `asks: ${q.triage.question.slice(0, 200)}` : q.triage?.why ?? "its comments could not be read"}`);
    }
    if (unread.length) console.log(`\nUnread: ${unread.join(", ")}.`);
    if (!apply && rows.some((q) => q.triage?.verdict === "done")) console.log("\nRun with --apply to close the ones found done.");
  }
} catch (e) { console.error("clerk questions: " + e.message); process.exit(1); }
