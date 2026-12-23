import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { checkReverts } from "./check.mjs";
import { CannotCheck } from "./git.mjs";
import { textReport } from "./report.mjs";

const HELP = `Usage: no-silent-revert [options]

Fails when the head branch sets files back to content they had before
a recent change on the base branch.

Options:
  --base <ref>           branch the pull request targets (default: origin/main)
  --head <ref>           commit to check (default: HEAD)
  --repo <dir>           repository to read (default: current directory)
  --days <n>             days of base history to compare with, counted back
                         from the merge base (default: 30)
  --exclude <glob>       path to ignore, repeatable: dist/, *.snap, docs/**/*.pdf
  --tolerate <n>         number of reverted files accepted (default: 0)
  --allow-marker <text>  text that declares an intended revert (default: [allow-revert])
  --title <text>         pull request title, searched for the marker (default: $PR_TITLE)
  --json                 print the result as JSON
  -h, --help
  -v, --version

Exit codes: 0 no revert, or revert allowed; 1 revert found; 2 the check could not run.`;

/**
 * @param {string} flag
 * @param {string} value
 */
function wholeNumber(flag, value) {
  if (!/^\d+$/.test(value)) throw new CannotCheck(`--${flag} expects a whole number, got "${value}".`);
  return Number(value);
}

/** @param {string[]} argv */
function run(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      base: { type: "string", default: "origin/main" },
      head: { type: "string", default: "HEAD" },
      repo: { type: "string", default: "." },
      days: { type: "string", default: "30" },
      exclude: { type: "string", multiple: true, default: [] },
      tolerate: { type: "string", default: "0" },
      "allow-marker": { type: "string", default: "[allow-revert]" },
      title: { type: "string", default: process.env.PR_TITLE ?? "" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });

  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (values.version) {
    console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
    return 0;
  }

  const outcome = checkReverts({
    repo: values.repo,
    base: values.base,
    head: values.head,
    days: wholeNumber("days", values.days),
    exclude: values.exclude,
    tolerate: wholeNumber("tolerate", values.tolerate),
    allowMarker: values["allow-marker"],
    title: values.title,
  });
  console.log(values.json ? JSON.stringify(outcome, null, 2) : textReport(outcome));
  return outcome.failed ? 1 : 0;
}

/** @param {string[]} argv */
export function main(argv) {
  try {
    return run(argv);
  } catch (error) {
    const badArgument = /** @type {{ code?: string }} */ (error).code?.startsWith("ERR_PARSE_ARGS");
    if (!(error instanceof CannotCheck) && !badArgument) throw error;
    console.error(`no-silent-revert: ${/** @type {Error} */ (error).message}`);
    return 2;
  }
}
