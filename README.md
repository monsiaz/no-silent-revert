<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.svg">
  <img src="assets/header-light.svg" alt="no-silent-revert: a branch whose content points back to an old commit of main" width="880">
</picture>

# no-silent-revert

A CI check that fails a pull request when it sets files back to content the base branch has since replaced. It names each file and the commits the merge would undo.

A branch built from a stale copy does that. An agent or a careless rebase rewrites whole files from an old snapshot, the tree is consistent with itself, the tests pass, and the merge removes work that was already on main.

## Input and output

Input: a git repository, the ref of the base branch and the commit to check. Output: each reverted file with the commits the merge would undo, and an exit code.

Inputs of the action:

| Input | Default | |
| --- | --- | --- |
| `base` | `origin/<base branch>` | Ref of the branch the pull request targets |
| `head` | head commit of the pull request | Commit to check |
| `allow-marker` | `[allow-revert]` | Text that declares an intended revert |
| `title` | pull request title | Text searched for the marker |
| `exclude` | none | Paths to ignore, one glob per line |
| `days` | `30` | Days of base history to compare with |
| `tolerate` | `0` | Number of reverted files accepted |
| `working-directory` | `.` | Repository to check |

Options of the command line:

```text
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
```

Exit codes: `0` no revert or revert allowed, `1` revert found, `2` the check could not run (unknown ref, no merge base, clone too shallow).

`--json` prints the merge base and, for each reverted path, the full ids, dates and subjects of the commits it undoes:

```json
{
  "path": "src/cart/vat.js",
  "undoes": [
    {
      "sha": "8db5194665a68fac49ca353ddd9bc39a3b247d87",
      "date": "2026-11-04",
      "subject": "Round totals to the cent, add VAT"
    }
  ]
}
```

## Stack and requirements

- Node 20 or later and git
- No dependency, no build step
- The action is a composite step that runs the CLI with the `node` of the runner (20 or later).

### History depth

The check needs every base commit of the window and one commit older. With `actions/checkout` that means `fetch-depth: 0`. On a large repository add `filter: blob:none`. The check reads commits and trees: on a blobless clone of the example it runs without downloading one blob. Git fetches file contents only when it has to compare two files to detect a rename.

A shallow clone that stops inside the window exits `2` and names the commit where it stops. It never passes on missing history.

## Run

### GitHub Action

```yaml
name: No silent revert

on:
  pull_request:
    types: [opened, synchronize, reopened, edited]

jobs:
  no-silent-revert:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: monsiaz/no-silent-revert@v0.1.0
        with:
          exclude: |
            dist/
            *.snap
```

`edited` reruns the check when someone adds the marker to the title. On failure the report is also written to the job summary.

### Command line

```console
$ npx github:monsiaz/no-silent-revert --base origin/main
```

### Development

```console
$ npm ci
$ npm run lint && npm run typecheck && npm test
```

The sources are plain ES modules typed with JSDoc and checked by `tsc --strict`. The tests build scratch repositories with git and cover the stale tree, partial reverts, renames, merge commits, excludes, the marker and shallow clones.

## Result

The fixture builds a small shop repository. Its branch `agent/footer-copy` changes one line of the footer, but the commit carries a tree from before the last two commits of main.

```console
$ git clone https://github.com/monsiaz/no-silent-revert && cd no-silent-revert
$ sh examples/stale-branch.sh /tmp/demo-shop
$ node bin/no-silent-revert.mjs --repo /tmp/demo-shop --base main --head agent/footer-copy
3 files in agent/footer-copy are back to content that main has since replaced.

  undoes 4075ada 2026-11-03 Free shipping from 50 EUR, count quantities in the total
    src/cart/shipping.js
    src/cart/totals.js

  undoes 8db5194 2026-11-04 Round totals to the cent, add VAT
    src/cart/totals.js
    src/cart/vat.js

The branch was probably built from a stale copy. Rebase on main and keep its version of the files you did not mean to change.
If the revert is intended, put [allow-revert] in the pull request title or in a commit message.
$ echo $?
1
```

That branch is one commit ahead of main and zero behind. A rule that requires branches to be up to date lets it through.

### Where it comes from

On 11 October 2026, in a repository where several coding agents open pull requests in parallel, two squash merges committed from a stale tree set 97 files back to earlier content. They undid six merged pull requests and part of a seventh. CI was green both times.

The cause was a `git reset --soft origin/main` after a fetch, followed by a commit that still carried the old tree. The check written that day, replayed on the two merges, blocked 70 and 27 files. This repository is a rewrite of it for any repository. The original has run in production since October 2026.

### How it decides

1. Take the merge base of `base` and `head`. Only paths whose blob differs between the merge base and `head` are examined, so a branch that is behind and left a file alone is never flagged for it.
2. Read the first-parent commits of the base branch whose commit date falls in the `days` before the merge base, with the blob each path had before and after each commit.
3. A path is reverted when its blob at `head` equals the blob it had before one of those commits. The comparison is the git blob id: byte for byte, no similarity threshold. File mode is ignored.
4. An absent file counts as content. Deleting a file that the base branch added inside the window undoes the commit that added it.
5. When several earlier contents match, the nearest wins. The report lists the commits between that content and the merge base, newest first.
6. The old path of a rename made by the branch is not counted as a deletion, unless the new path is itself a revert. That second case is a branch undoing a rename made on the base branch, and both paths are reported.
7. Paths matching an `exclude` glob are skipped. `*` and `?` stay inside a path segment, `**` crosses segments, a glob without a slash matches a file name at any depth, a trailing slash matches a directory.
8. The check fails when more files are reverted than `tolerate`, unless the marker appears in the title or in a commit message between the merge base and `head`. The list is printed in both cases.

The window is counted from the merge base and not from today, so the verdict on a given pair of commits never changes.

Merge commits are read against their first parent. On a base branch made of merge commits, the commit reported as undone is the merge of the pull request. A branch that merges the base branch and keeps its own old version of a file is caught the same way as a stale commit.

## Limits

Exact content only: a file set back to an old version and then edited on one line passes. The check looks `days` back along the first-parent history of the base branch and no further.

A deliberate undo without the marker fails. So does a single-value file, such as a version pin, set back to a value it had inside the window. Use the marker or `tolerate`.

### What else exists

Searched on GitHub and the web on 23 December 2026.

- [sync-guard](https://github.com/DomVinyard/sync-guard): a Claude Code plugin that installs a `pre-push` hook. It refuses a push when a file matches the content it had in one of the last 20 commits of the protected branch, and adds a line-overlap heuristic for near reverts.
- [stale-revert-gate](https://github.com/Aleteria031/stale-revert-gate): a `pre-commit` hook in Python that warns when a staged file equals one of its last 20 revisions.
- Branch protection with required up-to-date branches, and merge queues: they check ancestry and run the tests on the merged result. A stale tree committed on top of the current tip passes both when the tests pass, as in the example above.

Both hooks run on the machine that writes the commit, and `--no-verify` skips them. `no-silent-revert` runs on the pull request, where it can be a required check for every author. It compares against the merge base and reports the commits being undone.

## Licence

MIT, see `LICENSE`. [Simon Azoulay](https://github.com/monsiaz).
