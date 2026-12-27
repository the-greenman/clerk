import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FILES } from "../scripts/issue-templates.mjs";

test("work item template carries the filing shape", () => {
  const t = FILES["work-item.md"];
  for (const s of ['Answers: SP-nn', "Part of ", "Remedy:", "Ruling:", "## Problem", "## Technical plan", "## Acceptance"]) assert.ok(t.includes(s), s);
});
test("bug template is labelled bug and has no Answers line", () => {
  const t = FILES["bug.md"];
  assert.match(t, /labels: bug/);
  assert.ok(!t.includes("Answers:"));
});
test("blank issues are off", () => assert.match(FILES["config.yml"], /blank_issues_enabled: false/));
test("committed templates match the generator", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/issue-templates.mjs", import.meta.url)), "--check"], { stdio: "pipe" });
});
test("the first body line is Answers, and config.yml opens with a YAML comment", () => {
  assert.match(FILES["work-item.md"].split("---\n")[2], /^Answers: SP-nn/);
  assert.match(FILES["config.yml"], /^#/);
  assert.ok(!FILES["config.yml"].split("\n").slice(1).some((l) => l.includes("<!--")));
});
