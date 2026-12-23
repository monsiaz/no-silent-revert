/**
 * @typedef {import("./git.mjs").BlobChange} BlobChange
 * @typedef {import("./git.mjs").BaseCommit} BaseCommit
 * @typedef {{ sha: string, date: string, subject: string }} UndoneCommit
 * @typedef {{ path: string, undoes: UndoneCommit[] }} Revert
 */

/**
 * A path is reverted when the branch gives it content it had before one of the base commits.
 * The nearest match wins, so `undoes` lists the fewest commits that explain the content, newest first.
 *
 * @param {Map<string, BlobChange>} branchChanges
 * @param {Map<string, string>} branchRenames
 * @param {BaseCommit[]} baseHistory newest first
 * @returns {Revert[]}
 */
export function findReverts(branchChanges, branchRenames, baseHistory) {
  /** @type {Map<string, { commit: UndoneCommit, before: string | null }[]>} */
  const editsByPath = new Map();
  for (const { sha, date, subject, changes } of baseHistory) {
    for (const [path, { before }] of changes) {
      if (!branchChanges.has(path)) continue;
      const edits = editsByPath.get(path) ?? [];
      edits.push({ commit: { sha, date, subject }, before });
      editsByPath.set(path, edits);
    }
  }

  /** @type {Map<string, Revert>} */
  const reverts = new Map();
  for (const [path, edits] of editsByPath) {
    const headBlob = /** @type {BlobChange} */ (branchChanges.get(path)).after;
    const depth = edits.findIndex((edit) => edit.before === headBlob);
    if (depth > -1) reverts.set(path, { path, undoes: edits.slice(0, depth + 1).map((edit) => edit.commit) });
  }

  // The old path of a rename is absent at head like a deleted file. It only counts
  // when the new path is itself a revert, which is a rename made on base being undone.
  for (const [from, to] of branchRenames) {
    if (!reverts.has(to)) reverts.delete(from);
  }
  return [...reverts.values()].sort((a, b) => a.path.localeCompare(b.path));
}
