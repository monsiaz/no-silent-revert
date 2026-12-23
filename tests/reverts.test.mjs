import assert from "node:assert/strict";
import { test } from "node:test";
import { checkReverts } from "../src/check.mjs";
import { scratchRepo } from "./repo.mjs";

/** @param {string} repo @param {Partial<import("../src/check.mjs").CheckOptions>} [options] */
function check(repo, options = {}) {
  return checkReverts({
    repo, base: "main", head: "feature", days: 30, exclude: [], tolerate: 0, allowMarker: "[allow-revert]", title: "", ...options,
  });
}

/** @param {import("../src/check.mjs").Outcome} outcome */
function revertedPaths(outcome) {
  return outcome.reverts.map((revert) => revert.path);
}

/** @param {import("../src/check.mjs").Outcome} outcome @param {string} path */
function undoneBy(outcome, path) {
  return outcome.reverts.find((revert) => revert.path === path)?.undoes.map((commit) => commit.subject);
}

test("a branch committed from a stale tree reverts every file main changed since", () => {
  const { dir, git, write, commit } = scratchRepo();
  commit(1, "change a and b", { "a.txt": "a2\n", "b.txt": "b2\n" });
  commit(2, "add d", { "d.txt": "d1\n" });
  git(["checkout", "-q", "-b", "feature", "HEAD~2"]);
  write({ "c.txt": "c2 intended\n" });
  git(["reset", "-q", "--soft", "main"]);
  commit(3, "intended change to c");

  const outcome = check(dir);
  assert.deepEqual(revertedPaths(outcome), ["a.txt", "b.txt", "d.txt"]);
  assert.deepEqual(undoneBy(outcome, "a.txt"), ["change a and b"]);
  assert.deepEqual(undoneBy(outcome, "d.txt"), ["add d"]);
  assert.equal(outcome.failed, true);
});

test("a partial revert lists only the files set back", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "change a and b", { "a.txt": "a2\n", "b.txt": "b2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(2, "edit c, and a from an old copy", { "a.txt": "a1\n", "c.txt": "c2\n" });

  assert.deepEqual(revertedPaths(check(dir)), ["a.txt"]);
});

test("content from several changes ago names every commit it undoes, newest first", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "a to a2", { "a.txt": "a2\n" });
  commit(2, "a to a3", { "a.txt": "a3\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(3, "a back to a1", { "a.txt": "a1\n" });

  assert.deepEqual(undoneBy(check(dir), "a.txt"), ["a to a3", "a to a2"]);
});

test("when main went back and forth, the nearest matching content wins", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "a to a2", { "a.txt": "a2\n" });
  commit(2, "a back to a1", { "a.txt": "a1\n" });
  commit(3, "a to a2 again", { "a.txt": "a2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(4, "a to a1", { "a.txt": "a1\n" });

  assert.deepEqual(undoneBy(check(dir), "a.txt"), ["a to a2 again"]);
});

test("new content, new files and a branch that is only behind main are not reverts", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "a to a2", { "a.txt": "a2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(2, "work", { "a.txt": "a3\n", "c.txt": "c2\n", "fresh.txt": "new\n" });
  git(["checkout", "-q", "main"]);
  commit(3, "b to b2 after the branch point", { "b.txt": "b2\n" });

  const outcome = check(dir);
  assert.deepEqual(outcome.reverts, []);
  assert.equal(outcome.changedFiles, 3);
  assert.equal(outcome.failed, false);
});

test("content main reached after the branch point is not a revert", () => {
  const { dir, git, commit } = scratchRepo();
  git(["checkout", "-q", "-b", "feature"]);
  commit(1, "same fix as main, made on the branch", { "a.txt": "a2\n" });
  git(["checkout", "-q", "main"]);
  commit(2, "a to a2", { "a.txt": "a2\n" });
  commit(3, "a to a3", { "a.txt": "a3\n" });

  assert.deepEqual(check(dir).reverts, []);
});

test("deleting a file main added inside the window is a revert, deleting an older one is not", () => {
  const { dir, git, commit } = scratchRepo();
  commit(40, "add d", { "d.txt": "d1\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(41, "drop a and d", { "a.txt": null, "d.txt": null });

  assert.deepEqual(revertedPaths(check(dir)), ["d.txt"]);
});

test("changes older than the window are ignored until --days covers them", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "a to a2", { "a.txt": "a2\n" });
  commit(50, "b to b2", { "b.txt": "b2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(51, "a and b back", { "a.txt": "a1\n", "b.txt": "b1\n" });

  assert.deepEqual(revertedPaths(check(dir, { days: 30 })), ["b.txt"]);
  assert.deepEqual(revertedPaths(check(dir, { days: 60 })), ["a.txt", "b.txt"]);
});

test("the window is counted from the merge base, so the verdict does not depend on today's date", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "a to a2", { "a.txt": "a2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(400, "a back, a year later", { "a.txt": "a1\n" });

  assert.deepEqual(revertedPaths(check(dir)), ["a.txt"]);
});

test("renaming a file main added recently is not a revert", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "add guide", { "docs/guide.md": "# Guide\n\nInstall, then run.\n" });
  git(["checkout", "-q", "-b", "feature"]);
  git(["mv", "docs/guide.md", "docs/getting-started.md"]);
  commit(2, "rename guide");

  assert.deepEqual(check(dir).reverts, []);
});

test("undoing a rename made on main reports both paths", () => {
  const { dir, git, commit } = scratchRepo();
  git(["mv", "a.txt", "alpha.txt"]);
  commit(1, "rename a to alpha");
  git(["checkout", "-q", "-b", "feature"]);
  git(["mv", "alpha.txt", "a.txt"]);
  commit(2, "work from an old copy");

  const outcome = check(dir);
  assert.deepEqual(revertedPaths(outcome), ["a.txt", "alpha.txt"]);
  assert.deepEqual(undoneBy(outcome, "alpha.txt"), ["rename a to alpha"]);
});

test("on a main made of merge commits, the undone commit is the merge", () => {
  const { dir, git, commit } = scratchRepo();
  git(["checkout", "-q", "-b", "topic"]);
  commit(1, "a to a2", { "a.txt": "a2\n" });
  commit(2, "a to a3", { "a.txt": "a3\n" });
  git(["checkout", "-q", "main"]);
  git(["merge", "-q", "--no-ff", "topic", "-m", "Merge pull request #7 from topic"], {
    GIT_AUTHOR_DATE: "2026-06-04T12:00:00Z", GIT_COMMITTER_DATE: "2026-06-04T12:00:00Z",
  });
  git(["checkout", "-q", "-b", "feature"]);
  commit(4, "a from an old copy", { "a.txt": "a1\n" });

  assert.deepEqual(undoneBy(check(dir), "a.txt"), ["Merge pull request #7 from topic"]);
});

test("a branch that merges main and keeps its own stale files is caught", () => {
  const { dir, git, commit } = scratchRepo();
  git(["checkout", "-q", "-b", "feature"]);
  commit(1, "edit c", { "c.txt": "c2\n" });
  git(["checkout", "-q", "main"]);
  commit(2, "a to a2", { "a.txt": "a2\n" });
  git(["checkout", "-q", "feature"]);
  git(["merge", "-q", "--no-commit", "main"]);
  git(["checkout", "HEAD", "--", "a.txt"]);
  commit(3, "Merge main into feature");

  const outcome = check(dir);
  assert.deepEqual(revertedPaths(outcome), ["a.txt"]);
  assert.deepEqual(undoneBy(outcome, "a.txt"), ["a to a2"]);
});

test("a clean merge of main into the branch is not a revert", () => {
  const { dir, git, commit } = scratchRepo();
  git(["checkout", "-q", "-b", "feature"]);
  commit(1, "edit c", { "c.txt": "c2\n" });
  git(["checkout", "-q", "main"]);
  commit(2, "a to a2", { "a.txt": "a2\n" });
  git(["checkout", "-q", "feature"]);
  git(["merge", "-q", "main", "-m", "Merge main into feature"]);

  assert.deepEqual(check(dir).reverts, []);
});

test("excluded paths are not checked", () => {
  const { dir, git, write, commit } = scratchRepo();
  commit(1, "build and lockfile", { "dist/app.js": "build 1\n", "package-lock.json": "{}\n" });
  commit(2, "rebuild", { "dist/app.js": "build 2\n", "package-lock.json": '{"v":2}\n', "a.txt": "a2\n" });
  git(["checkout", "-q", "-b", "feature", "HEAD~1"]);
  write({ "c.txt": "c2\n" });
  git(["reset", "-q", "--soft", "main"]);
  commit(3, "edit c");

  assert.deepEqual(revertedPaths(check(dir)), ["a.txt", "dist/app.js", "package-lock.json"]);
  assert.deepEqual(revertedPaths(check(dir, { exclude: ["dist/", "package-lock.json"] })), ["a.txt"]);
});

test("the marker in the title or in a branch commit message allows the revert", () => {
  const { dir, git, commit } = scratchRepo();
  const shipped = commit(1, "a to a2", { "a.txt": "a2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  git(["revert", "--no-edit", shipped]);

  const silent = check(dir);
  assert.deepEqual(revertedPaths(silent), ["a.txt"]);
  assert.equal(silent.failed, true);

  const declaredInTitle = check(dir, { title: "Revert the a2 change [allow-revert]" });
  assert.equal(declaredInTitle.allowedBy, "title");
  assert.equal(declaredInTitle.failed, false);
  assert.deepEqual(revertedPaths(declaredInTitle), ["a.txt"]);

  git(["commit", "-q", "--amend", "-m", 'Revert "a to a2"\n\nBroke checkout. [allow-revert]']);
  const declaredInCommit = check(dir);
  assert.equal(declaredInCommit.allowedBy, "commit message");
  assert.equal(declaredInCommit.failed, false);
});

test("tolerate accepts up to that many reverted files", () => {
  const { dir, git, commit } = scratchRepo();
  commit(1, "a and b", { "a.txt": "a2\n", "b.txt": "b2\n" });
  git(["checkout", "-q", "-b", "feature"]);
  commit(2, "back", { "a.txt": "a1\n", "b.txt": "b1\n" });

  assert.equal(check(dir, { tolerate: 2 }).failed, false);
  assert.equal(check(dir, { tolerate: 1 }).failed, true);
});
