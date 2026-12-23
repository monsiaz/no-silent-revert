# Changelog

## 0.1.0 (2026-12-23)

First release.

- CLI `no-silent-revert` with `--base`, `--head`, `--days`, `--exclude`, `--tolerate`, `--allow-marker`, `--title` and `--json`.
- Composite GitHub Action with the same inputs. It reads the pull request title for the marker and writes the report to the job summary on failure.
- Exit code 2, with the commit where the history stops, on a clone too shallow to decide.
