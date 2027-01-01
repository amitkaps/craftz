/** @prose
 * # Release
 *
 * `craftz release 0.5.0` opens the pull request that releases the package the folder's `origin`
 * names. Once CI passes it merges, and the package's release workflow does the rest. A package
 * runs it as `pnpm craftz release`, like `pr` and `status`.
 *
 * It releases what's on `main`, whatever branch the folder is on and whatever it has changed. It
 * builds a commit on `origin/main` with git's plumbing, so the folder's branch, index and files
 * stay as they are, and pushes it as `release-X.Y.Z`. It needs `gh` logged in and a folder that
 * can push. That is the same in a laptop's checkout and a Claude Code cloud session, whose proxy
 * refuses the API calls that would make the branch. The commit sets `version` in `package.json`.
 * Then it opens a pull request titled `vX.Y.Z`, labelled `internal`, and turns on auto-merge.
 *
 * The pull request's description is the release's summary, which goes above the generated notes.
 * `--notes "…"` gives it, and without that the editor opens for it. Left empty, the release has
 * only the generated notes. Without a terminal, as under an agent, the editor would wait unseen,
 * so it stops and asks for `--notes`, before anything changes on GitHub.
 *
 * It reads `docs/plan.md` on `main` first, and stops unless the plan's summary names the version
 * and no step in it is ticked. A step is ticked as it merges, and then leaves, for "Where it is"
 * or the doc that states what it built ([docs-plan](../docs/rules.md#docs-plan)). So a plan that's
 * ready has nothing ticked, and it names the release. Updating the plan after a release was a
 * step nobody took, so it comes before.
 *
 * The pull request is opened with your login, not by a workflow, since GitHub doesn't run CI on
 * a pull request that a workflow's token opens, and `ci` is required.
 *
 * # Running it again
 *
 * Opening a release takes several calls, and GitHub can fail any of them. It failed once at
 * auto-merge, which left a whole pull request that nothing would merge. A second run then stopped,
 * at a branch that was already there. So the next run takes what the last one left, and the error
 * says to run it.
 *
 * - **An open pull request** from `release-X.Y.Z` gets its label and auto-merge. Its description
 *   stays, so no summary is asked for.
 * - **A pushed branch** with no open pull request is used where it holds the same tree on the same
 *   parent. Where it holds anything else, `release` stops and names the command that deletes it,
 *   since it never force-pushes.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addLabel, api, autoMerge, createPull, type Pull, pullFrom } from "./github.ts";
import { capture, OWNER, onMain, pkgIn } from "./reference.ts";
import { origin } from "./survey.ts";
import { temporary } from "./temp.ts";
import { type Parsed } from "./args.ts";
import { valueIn, whyOf } from "./shape.ts";
import { number, object, text as string } from "./readers.ts";

/** Why the plan isn't ready for this version, or undefined when it is. */
export function unready(plan: string, version: string): string | undefined {
  const body = plan.replace(/^---\n[\s\S]*?\n---\n/, "");
  const summary = body
    .split(/\n\s*\n/)
    .map((it) => it.trim())
    .find((it) => it && !it.startsWith("#"));
  if (!summary?.includes(version)) return `its summary doesn't name ${version}`;
  if (/^\s*- \[x\]/im.test(body))
    return "it has a ticked step, which belongs in Where it is or the doc that states it";
  return undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const USER = object({ login: string, id: number });

/** The author of the release commit: the folder's own git identity, or else the login's. */
function author(): NodeJS.ProcessEnv {
  const set = (key: string): boolean => {
    try {
      return !!execFileSync("git", ["config", key], { encoding: "utf8" }).trim();
    } catch {
      return false;
    }
  };
  if (set("user.name") && set("user.email")) return {};
  const { login, id } = USER(api("GET", "user"), "GitHub's user");
  const email = `${id}+${login}@users.noreply.github.com`;
  return {
    GIT_AUTHOR_NAME: login,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: login,
    GIT_COMMITTER_EMAIL: email,
  };
}

/** What opening a release asks of GitHub. */
export interface Releasing {
  /** The release's pull request, if one is open. */
  open(): Pull | undefined;
  /** Pushes the commit that sets the version, and opens its pull request, labelled. */
  create(): Pull;
  label(number: number): void;
  autoMerge(number: number): void;
}

/** Opens the release's pull request, or takes the open one, and turns on auto-merge. `found` says
 *  it was open already. */
export function openRelease(github: Releasing): { pull: Pull; found: boolean } {
  try {
    const open = github.open();
    const pull = open ?? github.create();
    if (open) github.label(open.number);
    github.autoMerge(pull.number);
    return { pull, found: Boolean(open) };
  } catch (error) {
    throw new Error(
      `${whyOf(error)}\nRun the same command again, which finishes what this run left.`,
      {
        cause: error,
      },
    );
  }
}

/** Whether `branch` on `origin` is missing, holds `commit`'s tree on its parent, or holds
 *  something else. */
export function onOrigin(dir: string, branch: string, commit: string): "absent" | "same" | "other" {
  const git = (...args: string[]): string => capture("git", args, dir).trim();
  const ref = `refs/heads/${branch}`;
  if (!git("ls-remote", "--heads", "origin", ref)) return "absent";
  git("fetch", "--quiet", "origin", ref);
  const change = (of: string): string => git("rev-parse", `${of}^{tree}`, `${of}^`);
  return change("FETCH_HEAD") === change(commit) ? "same" : "other";
}

/** Opens the pull request that releases the folder's package at a version. */
export async function release(dir: string, input: Parsed): Promise<void> {
  const given = input.text("notes");
  const [version, ...extra] = input.words;

  if (!version || extra.length || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    fail('Give a version: craftz release <X.Y.Z> [--notes "…"]');
  }
  const repo = origin(dir);
  if (!repo) fail(`craftz release: ${dir} has no origin on GitHub under ${OWNER}.`);

  const api = `repos/${OWNER}/${repo}`;
  const tag = `v${version}`;
  const branch = `release-${version}`;
  const exists = (path: string): boolean => {
    try {
      execFileSync("gh", ["api", path], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  };

  const file = await onMain(repo, "package.json");
  const text = file.text;
  const pkg = pkgIn(text);

  if (pkg.private) fail(`${repo} is private, so it isn't released`);
  if (pkg.version === version) fail(`${repo} is already at ${version}`);
  if (exists(`${api}/git/ref/tags/${tag}`)) fail(`${repo} already has ${tag}`);

  let plan = "";
  try {
    plan = (await onMain(repo, "docs/plan.md")).text;
  } catch {
    fail(`${repo} has no docs/plan.md on main.`);
  }
  const why = unready(plan, version);
  if (why) {
    fail(
      `${repo}'s plan isn't ready for ${version}: ${why}.\n` +
        `Bring docs/plan.md up to date with pnpm pr, then release once it merges.`,
    );
  }

  const where = { cwd: dir, repo: `${OWNER}/${repo}` };

  /** The commit that sets the version, pushed as the release's branch, and its pull request. */
  function create(): Pull {
    function editor(): string {
      if (!process.stdin.isTTY)
        fail(`There's no terminal for an editor, so give the summary: --notes "…"`);
      const path = join(temporary("craftz-release-"), `${tag}.md`);
      writeFileSync(path, "");
      const edit = process.env["VISUAL"] ?? process.env["EDITOR"] ?? "vi";
      console.log(`Write ${repo} ${tag}'s summary, or leave it empty, then save and close.`);
      execFileSync("sh", ["-c", `${edit} "$1"`, "sh", path], { stdio: "inherit" });
      return readFileSync(path, "utf8").trim();
    }
    // Asked before anything changes on GitHub.
    const notes = given ?? editor();

    // Only the `version` line changes, so the file keeps its formatting.
    const bumped = text.replace(/("version":\s*")[^"]*(")/, `$1${version}$2`);

    const git = (args: string[], env: NodeJS.ProcessEnv = {}, input?: string): string => {
      try {
        return execFileSync("git", ["-c", "commit.gpgsign=false", ...args], {
          cwd: top,
          encoding: "utf8",
          env: { ...process.env, ...env },
          input,
          stdio: ["pipe", "pipe", "pipe"],
        }).trim();
      } catch (error) {
        const said = String(valueIn(error, "stderr") ?? error).trim();
        return fail(`git ${args[0]}: ${said.split("\n")[0]}`);
      }
    };
    // The paths below are from the repository's root, wherever the folder is inside it.
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
    git(["fetch", "--quiet", "origin", "main"]);
    const [mode, , blob] = git(["ls-tree", "origin/main", "package.json"]).split(/\s+/);
    if (blob !== file.sha)
      fail(`${repo}'s package.json changed on main while this ran. Run it again.`);

    // A commit built apart from the folder's index, so what the folder has changed stays as it is.
    const apart = { GIT_INDEX_FILE: join(temporary("craftz-release-"), "index") };
    const bumpedBlob = git(["hash-object", "-w", "--stdin"], {}, bumped);
    git(["read-tree", "origin/main"], apart);
    git(["update-index", "--cacheinfo", `${mode},${bumpedBlob},package.json`], apart);
    const commit = git(
      ["commit-tree", git(["write-tree"], apart), "-p", "origin/main", "-m", tag],
      author(),
    );

    const there = onOrigin(top, branch, commit);
    if (there === "other") {
      fail(
        `${branch} is on GitHub with another change and no open pull request.\n` +
          `Delete it, as \`git push origin --delete ${branch}\` does, then release again.`,
      );
    }
    if (there === "absent") git(["push", "--quiet", "origin", `${commit}:refs/heads/${branch}`]);
    return createPull(branch, tag, notes, "internal", where);
  }

  let opened;
  try {
    opened = openRelease({
      open: () => {
        const found = pullFrom(branch, where);
        return found?.state === "OPEN" ? found : undefined;
      },
      create,
      label: (number) => addLabel(number, "internal", where),
      autoMerge: (number) => autoMerge(number, where),
    });
  } catch (error) {
    return fail(whyOf(error));
  }

  const { pull, found } = opened;
  console.log(`✓ ${pull.url}`);
  if (found) console.log("  It was already open, so its description stays as it was.");
  console.log(
    "  Once it merges, approve the staged version on npmjs.com, or with npm stage approve.",
  );
}
