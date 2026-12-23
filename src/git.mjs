import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** The check could not run: unknown ref, no common history, clone too shallow. */
export class CannotCheck extends Error {}

/**
 * @typedef {{ before: string | null, after: string | null }} BlobChange blob ids, null when the path is absent
 * @typedef {{ sha: string, date: string, subject: string, changes: Map<string, BlobChange> }} BaseCommit
 */

/**
 * @param {string} repo
 * @param {string[]} args
 */
function git(repo, args) {
  try {
    return execFileSync("git", args, {
      cwd: repo,
      encoding: "utf8",
      maxBuffer: 1024 ** 3,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr = /** @type {{ stderr?: string }} */ (error).stderr ?? "";
    throw new CannotCheck(`git ${args[0]} failed: ${stderr.trim() || /** @type {Error} */ (error).message}`);
  }
}

/**
 * @param {string} repo
 * @param {string} ref
 */
function commitOf(repo, ref) {
  try {
    return git(repo, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]).trim();
  } catch {
    throw new CannotCheck(`Unknown ref "${ref}". Fetch it first, or pass --base and --head.`);
  }
}

/** @param {string} repo */
function shallowCommits(repo) {
  const file = resolve(repo, git(repo, ["rev-parse", "--git-path", "shallow"]).trim());
  return new Set(existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
}

const FETCH_HINT =
  "Fetch the full history (actions/checkout with fetch-depth: 0), or deepen the clone with git fetch --shallow-since.";

/**
 * @param {string} repo
 * @param {string} base
 * @param {string} head
 */
export function mergeBaseOf(repo, base, head) {
  const commits = [commitOf(repo, base), commitOf(repo, head)];
  try {
    return git(repo, ["merge-base", ...commits]).trim();
  } catch {
    const cause = shallowCommits(repo).size > 0 ? `The clone is shallow. ${FETCH_HINT}` : "They share no history.";
    throw new CannotCheck(`No merge base between "${base}" and "${head}". ${cause}`);
  }
}

/** @param {string} raw output of a git command run with --raw --no-abbrev -z */
function parseRawChanges(raw) {
  /** @type {Map<string, BlobChange>} */
  const changes = new Map();
  const fields = raw.split("\0");
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [, , before = "", after = ""] = /** @type {string} */ (fields[i]).trim().split(" ");
    changes.set(/** @type {string} */ (fields[i + 1]), { before: blobId(before), after: blobId(after) });
  }
  return changes;
}

/** @param {string} id */
function blobId(id) {
  return /^0+$/.test(id) ? null : id;
}

/**
 * Paths whose content differs between the merge base and the head.
 * @param {string} repo
 * @param {string} mergeBase
 * @param {string} head
 */
export function branchChanges(repo, mergeBase, head) {
  return parseRawChanges(git(repo, ["diff", "--raw", "--no-abbrev", "--no-renames", "-z", mergeBase, commitOf(repo, head)]));
}

/**
 * Renames made by the branch, old path to new path.
 * @param {string} repo
 * @param {string} mergeBase
 * @param {string} head
 */
export function branchRenames(repo, mergeBase, head) {
  const fields = git(repo, ["diff", "--name-status", "-M", "--diff-filter=R", "-z", mergeBase, commitOf(repo, head)]).split("\0");
  /** @type {Map<string, string>} */
  const renames = new Map();
  for (let i = 0; i + 2 < fields.length; i += 3) {
    renames.set(/** @type {string} */ (fields[i + 1]), /** @type {string} */ (fields[i + 2]));
  }
  return renames;
}

/**
 * @param {string} repo
 * @param {string} mergeBase
 * @param {string} head
 */
export function branchCommitMessages(repo, mergeBase, head) {
  return git(repo, ["log", "--format=%B", `${mergeBase}..${commitOf(repo, head)}`]);
}

/**
 * First-parent commits of the base branch made in the `days` before the merge base, newest first,
 * each with the blob ids it replaced.
 * @param {string} repo
 * @param {string} mergeBase
 * @param {number} days
 * @returns {BaseCommit[]}
 */
export function baseHistory(repo, mergeBase, days) {
  const mergeBaseTime = Number(git(repo, ["log", "-1", "--format=%ct", mergeBase]));
  const since = new Date((mergeBaseTime - days * 86_400) * 1000).toISOString();
  const log = git(repo, [
    "log", "--first-parent", "-m", "--raw", "--no-abbrev", "--no-renames", "-z",
    `--since=${since}`, "--format=%x01%H%x1f%cs%x1f%s", mergeBase,
  ]);
  const cut = shallowCommits(repo);
  return log.split("\x01").slice(1).map((entry) => {
    const headerEnd = entry.indexOf("\0");
    const [sha = "", date = "", subject = ""] = entry.slice(0, headerEnd).split("\x1f");
    if (cut.has(sha)) {
      throw new CannotCheck(
        `The clone is too shallow: it stops at ${sha.slice(0, 7)} (${date}), inside the ${days} days of history to check. ${FETCH_HINT}`,
      );
    }
    return { sha, date, subject, changes: parseRawChanges(entry.slice(headerEnd + 1)) };
  });
}
