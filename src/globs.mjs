const WILDCARDS = { "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]" };

/**
 * `*` and `?` stay inside a path segment, `**` crosses segments.
 * A glob without a slash matches a file name at any depth, a trailing slash matches a whole directory.
 * @param {string} glob
 */
function globToRegExp(glob) {
  const directory = glob.endsWith("/") ? `${glob}**` : glob;
  const rooted = directory.includes("/") ? directory.replace(/^\//, "") : `**/${directory}`;
  const source = rooted
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\/|\*\*|\*|\?/g, (wildcard) => WILDCARDS[/** @type {keyof typeof WILDCARDS} */ (wildcard)]);
  return new RegExp(`^${source}$`);
}

/**
 * @param {string[]} globs
 * @returns {(path: string) => boolean}
 */
export function pathMatcher(globs) {
  const patterns = globs.map(globToRegExp);
  return (path) => patterns.some((pattern) => pattern.test(path));
}
