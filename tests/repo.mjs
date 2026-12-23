import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
const FIRST_DAY = Date.UTC(2026, 5, 1, 12);
const CLI = fileURLToPath(new URL("../bin/no-silent-revert.mjs", import.meta.url));

/**
 * A scratch repository whose commits are dated one per call, by day number from 1 June 2026.
 * It starts with a.txt, b.txt and c.txt committed on main on day 0.
 */
export function scratchRepo() {
  const dir = mkdtempSync(join(tmpdir(), "no-silent-revert-"));

  /** @param {string[]} args @param {Record<string, string>} [env] */
  const git = (args, env = {}) =>
    execFileSync("git", [...IDENTITY, ...args], { cwd: dir, encoding: "utf8", stdio: "pipe", env: { ...process.env, ...env } }).trim();

  /** @param {Record<string, string | null>} files content by path, null deletes the path */
  const write = (files) => {
    for (const [path, content] of Object.entries(files)) {
      if (content === null) {
        rmSync(join(dir, path));
        continue;
      }
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
  };

  /** @param {number} day @param {string} message @param {Record<string, string | null>} [files] */
  const commit = (day, message, files = {}) => {
    write(files);
    const date = new Date(FIRST_DAY + day * 86_400_000).toISOString();
    git(["add", "-A"]);
    git(["commit", "-q", "--allow-empty", "--no-verify", "-m", message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
    return git(["rev-parse", "HEAD"]);
  };

  git(["init", "-q", "-b", "main"]);
  commit(0, "initial", { "a.txt": "a1\n", "b.txt": "b1\n", "c.txt": "c1\n" });
  return { dir, git, write, commit };
}

/** @param {string} repo @param {string[]} args @param {Record<string, string>} [env] */
export function runCli(repo, args, env = {}) {
  try {
    const stdout = execFileSync("node", [CLI, "--repo", repo, ...args], { encoding: "utf8", stdio: "pipe", env: { ...process.env, ...env } });
    return { status: 0, stdout, stderr: "" };
  } catch (error) {
    const { status, stdout, stderr } = /** @type {{ status: number, stdout: string, stderr: string }} */ (error);
    return { status, stdout, stderr };
  }
}
