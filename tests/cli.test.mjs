import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runCli, scratchRepo } from "./repo.mjs";

function staleBranch() {
  const repo = scratchRepo();
  repo.commit(1, "a to a2", { "a.txt": "a2\n" });
  repo.commit(2, "b to b2", { "b.txt": "b2\n" });
  repo.git(["checkout", "-q", "-b", "feature"]);
  repo.commit(3, "edit c from an old copy", { "a.txt": "a1\n", "c.txt": "c2\n" });
  return repo;
}

/** @param {string} source @param {string[]} options */
function cloneOf(source, options) {
  const dir = join(mkdtempSync(join(tmpdir(), "no-silent-revert-clone-")), "clone");
  execFileSync("git", ["clone", "-q", "--no-single-branch", "--branch", "feature", ...options, `file://${source}`, dir], { stdio: "pipe" });
  return dir;
}

const REFS = ["--base", "origin/main", "--head", "origin/feature"];

test("exits 1 and names the file and the commit it undoes", () => {
  const { dir } = staleBranch();
  const { status, stdout } = runCli(dir, ["--base", "main", "--head", "feature"]);
  assert.equal(status, 1);
  assert.match(stdout, /^1 file in feature is back to content that main has since replaced\.$/m);
  assert.match(stdout, /^ {2}undoes [0-9a-f]{7} 2026-06-02 a to a2\n {4}a\.txt$/m);
});

test("a head given as a full commit id is printed short", () => {
  const { dir, git } = staleBranch();
  const { stdout } = runCli(dir, ["--base", "main", "--head", git(["rev-parse", "feature"])]);
  assert.match(stdout, /^1 file in [0-9a-f]{7} is back to content/);
});

test("exits 0 on a branch without revert", () => {
  const { dir, git, commit } = scratchRepo();
  git(["checkout", "-q", "-b", "feature"]);
  commit(1, "edit c", { "c.txt": "c2\n" });
  const { status, stdout } = runCli(dir, ["--base", "main", "--head", "feature"]);
  assert.equal(status, 0);
  assert.match(stdout, /^ok: 1 file changed by feature/);
});

test("--json prints the reverts with full commit ids", () => {
  const { dir, git } = staleBranch();
  const { status, stdout } = runCli(dir, ["--base", "main", "--head", "feature", "--json"]);
  const outcome = JSON.parse(stdout);
  assert.equal(status, 1);
  assert.equal(outcome.failed, true);
  assert.equal(outcome.mergeBase, git(["rev-parse", "main"]));
  assert.deepEqual(outcome.reverts, [
    { path: "a.txt", undoes: [{ sha: git(["rev-parse", "main~1"]), date: "2026-06-02", subject: "a to a2" }] },
  ]);
});

test("the marker in $PR_TITLE or --title turns the failure into exit 0, and the list is still printed", () => {
  const { dir } = staleBranch();
  const fromEnv = runCli(dir, ["--base", "main", "--head", "feature"], { PR_TITLE: "Roll back a [allow-revert]" });
  assert.equal(fromEnv.status, 0);
  assert.match(fromEnv.stdout, /a\.txt/);
  assert.match(fromEnv.stdout, /Allowed: \[allow-revert\] is in the title\./);

  const customMarker = runCli(dir, ["--base", "main", "--head", "feature", "--allow-marker", "(rollback)", "--title", "Roll back a (rollback)"]);
  assert.equal(customMarker.status, 0);

  const wrongMarker = runCli(dir, ["--base", "main", "--head", "feature", "--allow-marker", "(rollback)", "--title", "Roll back a [allow-revert]"]);
  assert.equal(wrongMarker.status, 1);
});

test("exits 2 on an unknown ref, an unknown option and a malformed number", () => {
  const { dir } = staleBranch();
  const unknownRef = runCli(dir, ["--base", "origin/main"]);
  assert.equal(unknownRef.status, 2);
  assert.match(unknownRef.stderr, /Unknown ref "origin\/main"/);
  assert.equal(runCli(dir, ["--bse", "main"]).status, 2);
  assert.match(runCli(dir, ["--base", "main", "--days", "soon"]).stderr, /--days expects a whole number/);
});

test("a full clone and a blobless clone give the verdict of the source repository", () => {
  const { dir, git } = staleBranch();
  git(["config", "uploadpack.allowFilter", "true"]);
  for (const options of [[], ["--filter=blob:none"]]) {
    const { status, stdout } = runCli(cloneOf(dir, options), REFS);
    assert.equal(status, 1, options.join(" "));
    assert.match(stdout, /undoes [0-9a-f]{7} 2026-06-02 a to a2/);
  }
});

test("a shallow clone that cuts the history inside the window exits 2 and says how to fetch", () => {
  const { dir } = staleBranch();
  const { status, stdout, stderr } = runCli(cloneOf(dir, ["--depth", "2"]), REFS);
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /too shallow: it stops at [0-9a-f]{7} \(2026-06-02\), inside the 30 days of history to check/);
  assert.match(stderr, /fetch-depth: 0/);
});

test("a shallow clone without the merge base exits 2", () => {
  const { dir, git, commit } = staleBranch();
  git(["checkout", "-q", "main"]);
  commit(4, "main moves on", { "b.txt": "b3\n" });
  const { status, stderr } = runCli(cloneOf(dir, ["--depth", "1"]), REFS);
  assert.equal(status, 2);
  assert.match(stderr, /No merge base between "origin\/main" and "origin\/feature"\. The clone is shallow\./);
});

test("a shallow clone that reaches past the window is enough", () => {
  const { dir, git, commit } = scratchRepo();
  commit(20, "change older than the window", { "b.txt": "b2\n" });
  commit(60, "a to a2", { "a.txt": "a2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(61, "a from an old copy", { "a.txt": "a1\n" });

  const { status, stdout } = runCli(cloneOf(dir, ["--shallow-since", "2026-06-15"]), REFS);
  assert.equal(status, 1);
  assert.match(stdout, /undoes [0-9a-f]{7} 2026-07-31 a to a2/);
});
