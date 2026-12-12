/** @prose
 * # A pull request
 *
 * `craftz pr "<title>"` takes what's in the working tree to a pull request that merges itself
 * once CI passes, which is how every change reaches `main`. A repository runs it as `pnpm pr`, so
 * a person and an agent take the same steps everywhere, from the version the repository installs.
 *
 * On `main`, it starts a branch named after the title ([A branch's name](#a-branchs-name)). It
 * writes the format and the repository's generated files ([What it writes](#what-it-writes)).
 * Then it commits what's changed, with the title as the message, and merges in what the branch lacks from GitHub
 * ([Catching up](#catching-up)).
 * It writes the outline, runs `verify`, pushes, opens the pull request and turns on auto-merge.
 * `verify` checks and doesn't write, so the outline is written here, for the agent working on
 * the branch.
 * ([Where it starts](#where-it-starts) says what it does on another branch.)
 *
 * A package's pull request takes one label, `--label <label>`, from the ones its
 * `.github/notes.yml` groups the notes by. Without one it stops before anything is committed,
 * as CI would stop after. With one, it prints what the label is for, from craftz's
 * [labels](../reference/.github/labels.json), so whoever chose it reads the meaning and not only
 * the name. A site or a tool has no release notes, so it takes none.
 *
 * It first deletes the other local branches that merged, as `craftz gone` does ([gone.ts](gone.ts)).
 *
 * The title is the argument, or `--title` for a caller that names every value, as `gh pr create`
 * does. After a `--`, everything is the title, so one can open with a dash. A title that leaves no
 * letters or digits for a branch name stops before anything is committed.
 *
 * `--body <text>` is the description ([The description](#the-description)). `--wait` waits for
 * the merge, then switches to `main`, pulls, and deletes the branch. Without it, `pr` returns once
 * the pull request is open, so the next change can start while CI runs. A session's last change
 * takes `--wait`, to end on `main`. A repository that isn't a package always waits, since its `ci`
 * is the `verify` that `pr` ran ([Verified on the laptop](#verified-on-the-laptop)).
 * It stops before pushing a branch that has nothing new for `main`, as
 * [Nothing new](#nothing-new) says.
 */
import { existsSync, readFileSync } from "node:fs";
import { type Parsed } from "./args.ts";
import { gone, pullMain, step, unmerged, writeOutline } from "./gone.ts";
import {
  type Check,
  addLabel,
  autoMerge,
  checksOn,
  createPull,
  describePull,
  failedCheck,
  openPulls,
  pullFrom,
  pullNumber,
  postVerified,
  squashMerge,
  updateBranch,
} from "./github.ts";
import { capture, ciOnLaptop, readPkg, steps } from "./reference.ts";
import { standardScripts } from "./rules/scripts.ts";
import { LABELS } from "./settings.ts";
import { lowerHealth } from "./rules/tools.ts";
import { quietly } from "./quietly.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Runs a call to GitHub, and stops with its message in one line if it fails. */
function onGitHub<T>(call: () => T): T {
  try {
    return call();
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

const output = (command: string, ...args: string[]): string => capture(command, args).trim();

/** The labels CI accepts, read from the notes config the way the label workflow reads them. */
export const labelsIn = (notes: string): string[] =>
  [...notes.matchAll(/labels: \[(\w+)\]|^ +- (\w+)$/gm)].map((m) => m[1] ?? m[2] ?? "");

/** The branch a title starts on `main`. */
export const branchOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48)
    .replace(/-$/, "");

/** @prose
 * # A branch's name
 *
 * A branch that `pr` names keeps the folder of the branch it leaves, like `claude/`. A cloud
 * session is told to work on branches under its agent's name, so one named after the title alone
 * no longer followed that. A branch made on `main` has no folder to keep.
 */
/** The branch a title starts from the branch `from`, in the same folder. */
export const branchFrom = (from: string, title: string): string =>
  from.slice(0, from.lastIndexOf("/") + 1) + branchOf(title);

/** @prose
 * # Where it starts
 *
 * The title says which pull request a change is for, so on a branch other than `main`, the
 * branch's pull request decides.
 *
 * - **Open, with the same title:** the change goes into it.
 * - **Open, with another title:** it waits for that pull request to merge, then starts as on a
 *   merged one. Adding the change would merge it under that title. So the next change waits only
 *   when it's ready before the last one merged, and a failed check stops it, with the change kept.
 * - **Merged:** it starts a new branch from `origin/main`, carrying the working tree, so the
 *   merged commits stay behind. A squash merge leaves them looking unmerged, and a new pull
 *   request would carry them again. It stops if the branch has commits made after the merge, and
 *   says how to move them. A branch that only has the name is new, and takes the title's
 *   ([A reused name](#a-reused-name)).
 * - **Closed without merging:** it stops.
 * - **None:** the branch was made by hand, and the change goes on it.
 *
 * Before it starts a branch, or waits for another pull request, it looks for an open pull request
 * with the same title, and the change goes into that one, on its branch. So a change for
 * `craftz release`'s pull request, like markz's CDN link, goes in from `main` with the release's
 * title, `vX.Y.Z`.
 */
export type BranchPr = { number: number; title: string; state: string };
export type Start = { from: "here" | "main" | "origin" | "merge" } | { stop: string };

export function startOn(branch: string, title: string, pr?: BranchPr): Start {
  if (branch === "main") return { from: "main" };
  if (!pr) return { from: "here" };
  const it = `${branch} is #${pr.number}, "${pr.title}"`;
  if (pr.state === "MERGED") return { from: "origin" };
  if (pr.state === "CLOSED") return { stop: `${it}, closed without merging. Switch to main.` };
  if (pr.title === title) return { from: "here" };
  return { from: "merge" };
}

export type OpenPr = { title: string; headRefName: string };

/** The open pull request with exactly this title, of those GitHub's search found. */
export const titled = (prs: OpenPr[], title: string): OpenPr | undefined =>
  prs.find((it) => it.title === title);

/** @prose
 * # A reused name
 *
 * A branch made again under a merged pull request's name is a new branch. `pr` renames it after
 * the title, in the same folder, with its commits, and the change goes on it. That happens in a
 * cloud session, which is told to work on one branch by name.
 *
 * The old name isn't kept, so each branch has one pull request. A name with two leaves a lookup by
 * branch unsure which is meant, and makes the merged branch hard to tell from the new one. The
 * upstream goes with the name, since it points at the old branch on GitHub.
 *
 * The name finds the pull request, and the commits say whether the branch is still its own. It is
 * when they share one that `main` lacks, which a squash merge leaves behind. The pull request's
 * head is fetched from `refs/pull/<number>/head`, which GitHub keeps after the branch is gone, and
 * which holds commits this checkout may never have had, like an update from `main`.
 *
 * Counting every commit since that head refused such a branch, since `main` has moved on by at
 * least the squash commit. The only way past it looked like a force-push.
 *
 * Commits are matched by id, so one rewritten since, as by a rebase, counts as new work. Where it
 * adds nothing to `main`, `pr` still stops, as [Nothing new](#nothing-new) says.
 */
/** What a merged pull request, whose last commit is `head`, left on the branch checked out in
 *  `dir`. It's `reused` when the branch shares none of its commits, and so only has its name.
 *  Otherwise it's `nothing`, or the commits made on the branch since, oldest first. */
export function leftBy(
  number: number,
  head: string,
  dir = ".",
): "reused" | "nothing" | { after: string[] } {
  const commits = (...args: string[]): string[] =>
    capture("git", ["rev-list", ...args], dir)
      .split("\n")
      .filter(Boolean);
  capture(
    "git",
    [
      "fetch",
      "--quiet",
      "origin",
      "+refs/heads/main:refs/remotes/origin/main",
      `refs/pull/${number}/head`,
    ],
    dir,
  );
  const merged = new Set(commits(`origin/main..${head}`));
  if (!commits("origin/main..HEAD").some((commit) => merged.has(commit))) return "reused";
  // A merge of `main` made since has no work of its own to lose.
  const after = commits("--reverse", "--no-merges", "HEAD", `^${head}`, "^origin/main");
  return after.length ? { after } : "nothing";
}

/** Renames the branch checked out in `dir` to `name`, with its commits, and drops the upstream it
 *  had under its old name. */
export function renameBranch(name: string, dir = "."): void {
  step("git", "-C", dir, "branch", "--move", name);
  const format = "--format=%(upstream)";
  if (capture("git", ["for-each-ref", format, `refs/heads/${name}`], dir).trim()) {
    step("git", "-C", dir, "branch", "--unset-upstream");
  }
}

/** @prose
 * # The description
 *
 * A package's release notes are its pull requests' titles, and each description is the summary
 * behind its line. So a body given once stays with the branch until a pull request carries it.
 *
 * `pr` saves `--body` in git's `branch.<name>.description` before `verify` runs. A `verify` that
 * fails is followed by a run with the title alone, and that run's pull request opened with no
 * description. The run that opens it takes the saved body when it's given none. Git renames the
 * setting with the branch and deletes it with the branch, so nothing is left to clear.
 *
 * On a pull request that's open, `--body` replaces its description. It was once dropped there
 * without a word.
 */
/** Keeps `body` as the description of `branch`, for the run that opens its pull request. */
export const keepBody = (branch: string, body: string, dir = "."): void =>
  step("git", "-C", dir, "config", `branch.${branch}.description`, body);

/** The description a run kept for `branch`, or an empty one. */
export function keptBody(branch: string, dir = "."): string {
  try {
    // Git ends the value with a newline of its own, and the body is otherwise sent as given.
    return capture("git", ["config", "--get", `branch.${branch}.description`], dir).replace(
      /\n$/,
      "",
    );
  } catch {
    // Git exits 1 for a setting that isn't there.
    return "";
  }
}

/** The title given once, as the argument or `--title`, with words to name a branch from. */
function titleOf(given: Parsed): string {
  const title = given.text("title") ?? given.words[0];
  const spare = given.text("title") === undefined ? given.words.length > 1 : given.words.length > 0;
  if (!title || spare) {
    fail(
      'Give a title once: craftz pr "<title>" or craftz pr --title "<title>", then [--label <label>] [--body <text>] [--wait]',
    );
  }
  if (title.trim().toLowerCase() === "help") {
    fail('"help" is no title, and pr has no help word. For what pr does, run pnpm pr --help.');
  }
  if (!branchOf(title)) {
    fail(`"${title}" has no letters or digits to name its branch from. Give it a title in words.`);
  }
  return title;
}

/** What's wrong with `label`, given the labels the notes group by, or nothing. A package's pull
 *  request takes one of them, and any other takes none. */
export function labelProblem(known: string[], label: string | undefined): string | undefined {
  if (known.length && !label) return `Label this pull request with one of ${known.join(", ")}.`;
  if (label && !known.includes(label)) {
    return known.length
      ? `${label} isn't one of ${known.join(", ")}.`
      : "Only a package takes a label.";
  }
  return undefined;
}

/** The label given, checked against `.github/notes.yml`, with its meaning printed. */
function labelOf(given: Parsed): string | undefined {
  const NOTES = ".github/notes.yml";
  const known = existsSync(NOTES) ? labelsIn(readFileSync(NOTES, "utf8")) : [];
  const label = given.text("label");
  const problem = labelProblem(known, label);
  if (problem) fail(problem);
  // The meaning, where it's chosen, since a label read by its name alone gets picked wrong.
  const meaning = LABELS.find((each) => each.name === label)?.description;
  if (meaning) console.log(`pr: ${label} is for ${meaning}`);
  return label;
}

type Found = BranchPr & { headRefOid: string; url: string };

/** The branch's pull request, or none for `main`, a branch with none, or no `gh`. */
function foundFor(branch: string): Found | undefined {
  if (branch === "main") return undefined;
  try {
    return pullFrom(branch);
  } catch {
    // A branch with no pull request, or no `gh`, starts as a new one.
    return undefined;
  }
}

/** Switches to the branch of the open pull request titled `title`, and returns its name, or
 *  nothing where none is open. */
function joinOpen(title: string): string | undefined {
  const into = titled(openPulls(), title);
  if (!into) return undefined;
  const branch = into.headRefName;
  console.log(`"${title}" is open, so the change goes into ${branch}.`);
  step("git", "fetch", "--quiet", "origin", branch);
  let local = true;
  try {
    output("git", "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
  } catch {
    local = false;
  }
  // A local branch behind GitHub's catches up below, once the change is committed on it.
  if (local) step("git", "switch", "--quiet", branch);
  else step("git", "switch", "--quiet", "--track", `origin/${branch}`);
  return branch;
}

/** Stops where `branch` has commits made after `found` merged, saying how to move them. */
function stopOnWorkAfter(branch: string, title: string, found: Found): void {
  const left = leftBy(found.number, found.headRefOid);
  if (typeof left !== "object") return;
  const next = branchFrom(branch, title) === branch ? "<new-branch>" : branchFrom(branch, title);
  const short = left.after.map((commit) => commit.slice(0, 8)).join(" ");
  fail(
    `${branch} has commits made after #${found.number} merged. Move them with \`git switch --create ${next} origin/main\` and \`git cherry-pick ${short}\`, then run pnpm pr again.`,
  );
}

/** The branch the change for `title` goes on, switched to, and whether its pull request is open:
 *  this one, an open one with the same title, or a new one from `main`. */
async function branchFor(title: string): Promise<{ branch: string; open: boolean }> {
  // The branches that merged go first, apart from this one, which the steps below decide on.
  gone({ others: true });
  let branch = output("git", "branch", "--show-current");
  let found = foundFor(branch);
  if (found?.state === "MERGED" && leftBy(found.number, found.headRefOid) === "reused") {
    const own = branchFrom(branch, title);
    if (own !== branch) {
      renameBranch(own);
      console.log(`${branch} is the name of #${found.number}, which merged, so it's ${own} now.`);
      branch = own;
    }
    found = undefined;
  }
  const start = startOn(branch, title, found);
  if ("stop" in start) fail(start.stop);
  // A branch whose pull request is open has a copy on GitHub, which may have commits of its own.
  if (start.from === "here") return { branch, open: found?.state === "OPEN" };
  const joined = joinOpen(title);
  if (joined) return { branch: joined, open: true };
  let from = start.from;
  if (from === "merge" && found) {
    console.log(`Waiting for #${found.number}, "${found.title}", to merge first.`);
    const timing = await landed(found.number, found.url);
    console.log(
      `#${found.number} merged${timing && `, ${timing},`} so "${title}" starts from main.`,
    );
    from = "origin";
  }
  if (from === "origin" && found) stopOnWorkAfter(branch, title, found);
  const named = branchFrom(branch, title);
  step("git", "switch", "--create", named, ...(from === "origin" ? ["origin/main"] : []));
  return { branch: named, open: false };
}

/** @prose
 * # What it writes
 *
 * Before it commits, `pr` writes what a commit needs, which is the format and the files the
 * repository generates. It leaves out `fix`'s lint fixes, since `verify` lints the same tree again.
 *
 * So it runs `vp fmt` in place of `vp check --fix`, then each generator `fix` runs. `vp check
 * --fix` lints with types, and `checked` does it again. In a large application that was 17 of
 * `fix`'s 24 seconds, and the format 7. A lint error `fix` would have mended fails `verify`
 * instead, and `pnpm run fix` mends it.
 *
 * A `fix` that isn't [`scripts-fix`](../docs/rules.md#scripts-fix)'s runs whole, since only the
 * rule's form says which step is which. A repository without `fix` is one `scripts-required`
 * reports, so `pr` doesn't stop on it too.
 */
/** The commands `pr` runs to write the format and the generated files, from the `fix` script. */
export function writeSteps(fix: string | undefined): string[][] {
  if (fix === undefined) return [];
  const [start, ...rest] = steps(fix);
  const generators = rest.map((it) => it.split(/\s+/));
  const plain = generators.every(
    ([pnpm, run, name, ...more]) => pnpm === "pnpm" && run === "run" && name && !more.length,
  );
  return start === standardScripts.fix && plain
    ? [["pnpm", "exec", "vp", "fmt"], ...generators]
    : [["pnpm", "run", "fix"]];
}

/** Opens the pull request for what's in the working tree, and waits for it with `--wait`. */
export async function pr(given: Parsed): Promise<void> {
  const title = titleOf(given);
  const label = labelOf(given);
  const { branch, open } = await branchFor(title);
  const body = given.text("body");
  if (body !== undefined) keepBody(branch, body);

  // A conflict left by the last run is still in the tree, and `add --all` would commit its markers.
  const left = unresolved();
  if (left.length) fail(conflictAdvice(left));
  for (const [command, ...args] of writeSteps(readPkg(".").scripts?.fix)) step(command!, ...args);
  lowerHealth(".");
  if (output("git", "status", "--porcelain")) {
    step("git", "add", "--all");
    step("git", "commit", "--quiet", "--message", title);
  }
  step("git", "fetch", "--quiet", "origin", "main");
  if (!newOnMain()) fail(`${branch} has nothing that isn't on main.`);

  const laptop = ciOnLaptop(readPkg("."));
  let passed = verifyAndPush(branch, open, laptop);
  const opened = openPull(branch, title, body, label);
  console.log(`${opened.url}, after verify took ${took(passed.ms)}`);
  if (!laptop) {
    if (given.flag("wait")) await merged(branch, opened.number, opened.url);
    return;
  }
  const post = (): void =>
    onGitHub(() => postVerified(passed.sha, `verify passed on the laptop in ${took(passed.ms)}`));
  post();
  await merged(branch, opened.number, opened.url, () => {
    // GitHub reads a pull request as behind for a moment after a push, with `main` where it was.
    step("git", "fetch", "--quiet", "origin", "main");
    if (holds("origin/main")) return false;
    console.log(`main moved, so it's merged in, and verify runs again.`);
    passed = verifyAndPush(branch, true, laptop);
    post();
    return true;
  });
}

/** Whether `HEAD` has every commit of `ref`. */
function holds(ref: string): boolean {
  try {
    output("git", "merge-base", "--is-ancestor", ref, "HEAD");
    return true;
  } catch {
    return false;
  }
}

/** Runs `verify` on `branch` once it's caught up with GitHub, and pushes it. Returns the commit
 *  that passed and how long `verify` took. `own` is a branch GitHub has a copy of, to merge too. */
function verifyAndPush(branch: string, own: boolean, laptop: boolean): { sha: string; ms: number } {
  let ms = 0;
  let sha = "";
  const conflict = verifyCaughtUp(
    () => {
      writeOutline();
      const started = Date.now();
      sha = output("git", "rev-parse", "HEAD");
      quietly(["pnpm", "run", "verify"]);
      ms += Date.now() - started;
      const moved = laptop && movedBy(sha);
      if (moved) fail(moved);
    },
    ".",
    own ? branch : undefined,
  );
  if (conflict) fail(conflictAdvice(conflict.conflicts, conflict.from));
  step("git", "push", "--quiet", "--set-upstream", "origin", branch);
  return { sha, ms };
}

/** Opens the pull request from `branch`, or updates the open one, and turns on auto-merge. A
 *  failed call says so in a line. A pull request that opened but couldn't be labelled is labelled
 *  again by the next run, which finds it open. */
function openPull(
  branch: string,
  title: string,
  body: string | undefined,
  label: string | undefined,
): { number: number; url: string } {
  const opened = onGitHub(() => {
    const existing = pullFrom(branch);
    if (existing?.state !== "OPEN") {
      return createPull(branch, title, body ?? keptBody(branch), label);
    }
    if (label) addLabel(existing.number, label);
    if (body !== undefined) describePull(existing.number, body);
    return existing;
  });
  onGitHub(() => autoMerge(opened.number));
  return opened;
}

/** @prose
 * # Verified on the laptop
 *
 * In a repository that isn't a package, `ci` is the `verify` that `pr` runs, as
 * [CI](../docs/rules.md#ci) says. So `pr` posts a `ci` status on the commit `verify` passed, and
 * waits the seconds GitHub takes to merge it. It ends on `main`, so an agent never holds a branch.
 *
 * The status names a commit, so `pr` stops where `verify` moved `HEAD` or left the tree changed.
 * The commit would then differ from what passed.
 *
 * Where `main` moves before the merge, the pull request falls behind. GitHub's "update branch"
 * would make a commit nothing verified, so `pr` merges `main` in itself, runs `verify` again,
 * pushes and posts again. GitHub reads a pull request as behind for a moment after a push too, so
 * `pr` fetches `main` first, and asks again where it hasn't moved. A package's `ci` runs on GitHub Actions instead, since what it publishes
 * is built from what was pushed.
 */
/** What `verify` changed in `dir`, the checkout it ran on from `verified`, as a reason to stop, or
 *  nothing. `ci` posted on a commit that isn't what passed would let it merge unverified. */
export function movedBy(verified: string, dir = "."): string | undefined {
  const now = capture("git", ["rev-parse", "HEAD"], dir).trim();
  if (now !== verified) {
    return `HEAD moved from ${verified.slice(0, 7)} while verify ran, so what passed isn't what's committed. Run pnpm pr again.`;
  }
  const left = capture("git", ["status", "--porcelain"], dir).trim();
  if (left) {
    return `verify left changes in the tree:\n${left}\nCommit them, or stop verify writing them, and run pnpm pr again.`;
  }
  return undefined;
}

/** @prose
 * # Catching up
 *
 * Before `verify`, `pr` merges what GitHub has and the branch lacks, from `main` and from the pull
 * request's own copy there. [Its usage](../docs/usage.md#pr) says what a run does.
 *
 * - **`main`.** A conflict, or a test the merge breaks, shows up here and not on GitHub after the
 *   pull request opens. There it costs another push, another `ci` run and a second `verify`.
 * - **The branch's copy.** An open pull request's branch can gain commits on GitHub, as from its
 *   "Update branch" button or another checkout. A push without them is rejected. It's merged first,
 *   since it may have `main` merged in already. A new branch has no copy of its own, so a branch on
 *   GitHub that only shares its name is never merged.
 *
 * Either can move while `verify` runs, and the push would then be rejected, or open a pull request
 * that's behind, with a `ci` run it can't merge on. So `pr` looks again after `verify`. Where one
 * moved, it merges it and runs `verify` again, until both hold still over a run. That costs time
 * on the laptop, and saves a `ci` run.
 *
 * It's a merge and never a rebase, and it never force-pushes, since the branch may be on GitHub
 * already. A conflict stops `pr` before any push. The merge is left in the tree and not aborted,
 * so whoever resolves it has the markers in front of them. Running `pr` again after the commit
 * finds it already in the branch, so it merges nothing.
 *
 * It runs on the pull request a title adds to as well, since that branch is switched to first.
 */
export type Conflict = { conflicts: string[]; from: string };
export type CaughtUp = { merged: string[] } | Conflict;

/** Fetches `main`, and the branch `own` names if GitHub has it, and merges into the branch checked
 *  out in `dir` whichever it lacks any of. */
export function catchUp(dir = ".", own?: string): CaughtUp {
  const git = (...args: string[]): string => capture("git", args, dir).trim();
  const copy = own && git("ls-remote", "--heads", "origin", `refs/heads/${own}`);
  const merged: string[] = [];
  for (const name of own && copy ? [own, "main"] : ["main"]) {
    const from = `origin/${name}`;
    git("fetch", "--quiet", "origin", `+refs/heads/${name}:refs/remotes/${from}`);
    try {
      git("merge-base", "--is-ancestor", from, "HEAD");
      continue;
    } catch {
      // It has commits the branch lacks.
    }
    try {
      git("merge", "--no-edit", "--quiet", from);
      merged.push(from);
    } catch (error) {
      const conflicts = unresolved(dir);
      if (!conflicts.length) throw error;
      return { conflicts, from };
    }
  }
  return { merged };
}

/** Runs `verify` on the branch in `dir` once it's caught up, again for as long as GitHub moves
 *  during it. Returns the conflict that stopped it, or nothing once `verify` has run on all of
 *  what GitHub has. */
export function verifyCaughtUp(verify: () => void, dir = ".", own?: string): Conflict | undefined {
  for (let runs = 0; ; runs++) {
    const caught = catchUp(dir, own);
    if ("conflicts" in caught) return caught;
    const what = caught.merged.join(" and ");
    if (runs && !what) return undefined;
    if (what) {
      console.log(
        runs
          ? `${what} moved while verify ran. Merged it in, and verify runs again.`
          : `Merged ${what} into the branch, so verify runs on the result.`,
      );
    }
    verify();
  }
}

/** The files in `dir` a merge has left conflicted. */
export const unresolved = (dir = "."): string[] =>
  capture("git", ["diff", "--name-only", "--diff-filter=U"], dir).split("\n").filter(Boolean);

const conflictAdvice = (files: string[], from?: string): string =>
  `${from ? `Merging ${from}` : "The last merge"} conflicts in ${files.join(", ")}. ` +
  "Resolve them, commit, and run pnpm pr again.";

/** @prose
 * # Nothing new
 *
 * A branch has something new when merging it onto `main` changes `main`. Counting its commits
 * ahead of `main` isn't enough, since a squash merge leaves them looking unmerged, and a second
 * run would push them again, into a pull request with nothing to merge. A merge that conflicts
 * has something new.
 */
function newOnMain(): boolean {
  let merged: string;
  try {
    merged =
      output("git", "merge-tree", "--write-tree", "origin/main", "HEAD").split("\n")[0] ?? "";
  } catch {
    return true;
  }
  return merged !== output("git", "rev-parse", "origin/main^{tree}");
}

// The worktree other than this one that has `main` checked out, if there is one.
function mainElsewhere(): string | undefined {
  const here = output("git", "rev-parse", "--show-toplevel");
  const trees = output("git", "worktree", "list", "--porcelain").split("\n\n");
  const main = trees.find((tree) => tree.split("\n").includes("branch refs/heads/main"));
  const path = main?.match(/^worktree (.*)$/m)?.[1];
  return path && path !== here ? path : undefined;
}

/** @prose
 * # Waiting for the merge
 *
 * `--wait` waits this way for the merge, and so does a new title on a branch whose pull request is
 * open.
 *
 * It asks GitHub every ten seconds, and stops at the first check that fails, with the pull request
 * left open to fix and run again. A check counts by its latest run, since adding a label starts
 * a new run that cancels the old one. It stops at a conflict with `main` too. GitHub runs no `ci`
 * on a conflicted pull request, so one whose last checks passed would be waited on for good.
 *
 * It stops at a draft too. GitHub reports one whose checks passed as ready and refuses to merge
 * it, so a wait that kept trying never ended. What it says when it stops is what
 * [`gone`](gone.ts#your-pull-request) says.
 *
 * A pull request that falls behind `main`, because another merged first, has its branch updated,
 * so CI runs again on what it would merge, and it says so, since that's why the wait is longer.
 * `main` requires a branch that's up to date, and auto-merge doesn't update one.
 *
 * A pull request whose checks passed on an up-to-date branch is merged by the wait itself. GitHub's
 * auto-merge took up to twelve minutes after the checks passed, and the rules still decide what
 * merges, so merging it here loosens nothing. Auto-merge stays on for a pull request nobody waits for.
 *
 * Once it merges, it says how long CI took, how many times it ran, and how long the merge came
 * after it passed. That last can be minutes, since GitHub's auto-merge is sometimes slow to act.
 *
 * Then `--wait` switches to `main` and pulls. In a worktree, `main` is checked out in
 * another, so it switches to `origin/main` instead, detached, and the branch goes either way.
 * Last, it writes `outline.md` from what it's on, as `gone` does ([the outline](gone.ts#the-outline)).
 */
/** What the wait reads of a pull request. */
export type State = {
  state: string;
  mergeStateStatus: string;
  mergedAt?: string;
  statusCheckRollup: Check[];
  draft: boolean;
};

/** What the wait does next about a pull request. `ask` is to ask GitHub again. */
export type Next =
  | "merged"
  | "closed"
  | "update"
  | "merge"
  | "conflict"
  | "draft"
  | "ask"
  | { failed: string };

export function nextOf(pr: State): Next {
  if (pr.state === "MERGED") return "merged";
  if (pr.state === "CLOSED") return "closed";
  // GitHub runs no `ci` on a conflicted pull request, so there's nothing to wait for.
  if (pr.mergeStateStatus === "DIRTY") return "conflict";
  if (!pr.draft) {
    if (pr.mergeStateStatus === "BEHIND") return "update";
    if (pr.mergeStateStatus === "CLEAN") return "merge";
  }
  const failed = failedCheck(pr.statusCheckRollup);
  if (failed) return { failed: failed.name ?? "A check" };
  return pr.draft ? "draft" : "ask";
}

/** How long a span of time took, in seconds, minutes and seconds, or hours and minutes. */
export function took(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`;
}

/** What a merge took: the `ci` check's last run, the runs a fall behind added, and the wait after. */
export function timingOf(pr: State, updates = 0): string {
  const runs = pr.statusCheckRollup.filter((check) => check.name === "ci");
  const last = runs.reduce<Check | undefined>(
    (a, b) => ((b.startedAt ?? "") >= (a?.startedAt ?? "") ? b : a),
    undefined,
  );
  const at = (time?: string) => (time ? Date.parse(time) : NaN);
  const ci = at(last?.completedAt) - at(last?.startedAt);
  // A check that ended after the merge, like one the ruleset doesn't require, didn't hold it.
  const before = pr.statusCheckRollup
    .map((check) => at(check.completedAt))
    .filter((time) => time <= at(pr.mergedAt));
  const after = at(pr.mergedAt) - Math.max(...before);
  return [
    // A status, which `pr` posts outside a package, starts and ends at once, so it has no time.
    Number.isNaN(ci) || ci === 0 ? "" : `CI took ${took(ci)}`,
    updates ? `ran ${updates + 1} times` : "",
    !Number.isFinite(after) || after < 0 ? "" : `merged ${took(after)} after it passed`,
  ]
    .filter(Boolean)
    .join(", ");
}

async function landed(number: number, url: string, behind?: () => boolean): Promise<string> {
  let updates = 0;
  for (;;) {
    // A pull request verified on the laptop merges within seconds of its `ci`, so it's asked sooner.
    await new Promise((resolve) => setTimeout(resolve, behind ? 2_000 : 10_000));
    const now = pullNumber(number);
    const pr = { ...now, statusCheckRollup: checksOn(now.headRefOid) };
    const next = nextOf(pr);
    if (next === "merged") return timingOf(pr, updates);
    if (next === "closed") fail(`${url} was closed without merging.`);
    if (next === "update" && behind) {
      // GitHub's update would make a commit nothing verified, so `main` is merged in here.
      if (behind()) updates++;
    } else if (next === "update") {
      try {
        updateBranch(number);
        updates++;
        console.log(`${url} fell behind main, so its branch is updated and CI runs again.`);
      } catch {
        // A pull request that's merging reads as behind its own merge for a moment, and then
        // there's nothing to update, so a failed update only means asking again.
      }
    } else if (next === "merge") {
      // Auto-merge can wait minutes after the checks pass.
      try {
        squashMerge(number);
      } catch {
        // A merge that lost a race only means asking again.
      }
    } else if (next !== "ask") {
      // A conflict, a failed check or a draft, none of which clears by waiting.
      fail(`${url}: ${unmerged(pr, pr.statusCheckRollup)}`);
    }
  }
}

async function merged(
  branch: string,
  number: number,
  url: string,
  behind?: () => boolean,
): Promise<void> {
  const timing = await landed(number, url, behind);
  console.log(timing ? `Merged, ${timing}.` : "Merged.");
  const elsewhere = mainElsewhere();
  if (elsewhere) {
    step("git", "fetch", "--quiet", "--prune", "origin", "main");
    step("git", "switch", "--quiet", "--detach", "origin/main");
  } else {
    step("git", "switch", "--quiet", "main");
    pullMain();
  }
  step("git", "branch", "--quiet", "--delete", "--force", branch);
  writeOutline();
  console.log(
    elsewhere
      ? `Merged, and on origin/main, since main is in ${elsewhere}.`
      : "Merged, and on main.",
  );
}
