const PATHS_SHOWN_PER_COMMIT = 20;

/** @param {number} count */
function files(count) {
  return count === 1 ? "1 file" : `${count} files`;
}

/** @param {import("./check.mjs").Outcome} outcome */
export function textReport({ base, head: headRef, days, changedFiles, reverts, allowedBy, allowMarker, tolerate, failed }) {
  const head = /^[0-9a-f]{40}$/.test(headRef) ? headRef.slice(0, 7) : headRef;
  if (reverts.length === 0) {
    return `ok: ${files(changedFiles)} changed by ${head}, none set back to content ${base} had in the ${days} days before the merge base.`;
  }

  /** @type {Map<string, { title: string, paths: string[] }>} */
  const byCommit = new Map();
  for (const { path, undoes } of reverts) {
    for (const { sha, date, subject } of undoes) {
      const group = byCommit.get(sha) ?? { title: `${sha.slice(0, 7)} ${date} ${subject}`, paths: [] };
      group.paths.push(path);
      byCommit.set(sha, group);
    }
  }

  const verb = reverts.length === 1 ? "is" : "are";
  const lines = [`${files(reverts.length)} in ${head} ${verb} back to content that ${base} has since replaced.`];
  for (const { title, paths } of byCommit.values()) {
    lines.push("", `  undoes ${title}`);
    for (const path of paths.slice(0, PATHS_SHOWN_PER_COMMIT)) lines.push(`    ${path}`);
    if (paths.length > PATHS_SHOWN_PER_COMMIT) lines.push(`    and ${paths.length - PATHS_SHOWN_PER_COMMIT} more`);
  }
  lines.push("");

  if (allowedBy) {
    lines.push(`Allowed: ${allowMarker} is in the ${allowedBy}.`);
  } else if (!failed) {
    lines.push(`Tolerated: up to ${files(tolerate)}.`);
  } else {
    lines.push(
      `The branch was probably built from a stale copy. Rebase on ${base} and keep its version of the files you did not mean to change.`,
      `If the revert is intended, put ${allowMarker} in the pull request title or in a commit message.`,
    );
  }
  return lines.join("\n");
}
