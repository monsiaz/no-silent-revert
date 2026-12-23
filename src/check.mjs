import { baseHistory, branchChanges, branchCommitMessages, branchRenames, mergeBaseOf } from "./git.mjs";
import { pathMatcher } from "./globs.mjs";
import { findReverts } from "./reverts.mjs";

/**
 * @typedef {object} CheckOptions
 * @property {string} repo
 * @property {string} base
 * @property {string} head
 * @property {number} days
 * @property {string[]} exclude
 * @property {number} tolerate
 * @property {string} allowMarker
 * @property {string} title
 *
 * @typedef {object} Outcome
 * @property {string} base
 * @property {string} head
 * @property {string} mergeBase
 * @property {number} days
 * @property {number} changedFiles
 * @property {import("./reverts.mjs").Revert[]} reverts
 * @property {"title" | "commit message" | null} allowedBy
 * @property {string} allowMarker
 * @property {number} tolerate
 * @property {boolean} failed
 */

/**
 * @param {CheckOptions} options
 * @returns {Outcome}
 */
export function checkReverts({ repo, base, head, days, exclude, tolerate, allowMarker, title }) {
  const mergeBase = mergeBaseOf(repo, base, head);
  const excluded = pathMatcher(exclude);
  const changes = new Map([...branchChanges(repo, mergeBase, head)].filter(([path]) => !excluded(path)));
  const reverts = findReverts(changes, branchRenames(repo, mergeBase, head), baseHistory(repo, mergeBase, days));

  /** @type {Outcome["allowedBy"]} */
  let allowedBy = null;
  if (title.includes(allowMarker)) allowedBy = "title";
  else if (branchCommitMessages(repo, mergeBase, head).includes(allowMarker)) allowedBy = "commit message";

  return {
    base,
    head,
    mergeBase,
    days,
    changedFiles: changes.size,
    reverts,
    allowedBy,
    allowMarker,
    tolerate,
    failed: allowedBy === null && reverts.length > tolerate,
  };
}
