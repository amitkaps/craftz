/** @prose
 * # Merged branches
 *
 * `craftz gone` deletes each local branch that merged. A repository runs it as `pnpm gone`, and
 * it works where no git alias is set, like an agent's machine. `craftz pr` runs it first, so the
 * branches go without anyone remembering to.
 *
 * A branch merged when any of these holds:
 *
 * - **Its last commit is a merged pull request's last commit.** That catches a branch GitHub kept,
 *   and one that never tracked GitHub's, like `gh pr checkout`'s or one fetched by hand.
 * - **Its last commit is on `main`,** and no other worktree has it checked out. It has nothing
 *   `main` lacks. A branch that's new looks the same, and in another worktree someone may be about
 *   to work on it, like a second agent.
 * - **Its branch on GitHub is gone, and a pull request that merged from it holds its last commit.**
 *   That catches a checkout left behind its pull request, as the "Update branch" button leaves it.
 *
 * All three compare commits, so a branch with a commit made after its merge is kept. GitHub
 * deleting a branch isn't enough. It once was, and `gone` deleted commits that were nowhere else.
 * `gone` names the branches it keeps in one line, with one command that deletes them all. A
 * paragraph for each filled the screen on every run where several were kept, so how to check one
 * is in [its usage](../docs/usage.md#gone).
 *
 * The 100 pull requests closed most recently come from `gh`, and without it only `main` counts.
 * So a squash-merged branch stays, since keeping one costs less than losing a commit.
 *
 * The branch you're on may have a pull request that's ready but not yet merged, since GitHub's
 * auto-merge can take minutes after the checks pass. So when its checks passed on an up-to-date
 * branch, `gone` merges it first, as `pr`'s wait does ([pr.ts](pr.ts#waiting-for-the-merge)).
 * Otherwise it says where the pull request stands ([below](#your-pull-request)).
 *
 * A squash merge puts a new commit on `main`, so git can't tell the branch merged, and it's
 * deleted with `--force`. When the branch you're on is one of them, it switches to `main` and
 * pulls first, and on `main` it pulls too. So `gone` before a change starts it from what's live,
 * and that's when `AGENTS.md` says to run it. A pull moves any commit of `main`'s own aside
 * ([below](#commits-on-main)). `pr` leaves the branch you're on to its own rules ([pr.ts](pr.ts)).
 *
 * Git won't delete a branch that another worktree has checked out, so that worktree is removed
 * first. One git won't remove, such as one with changes, is kept with its branch, and `gone` goes on.
 *
 * Then it writes `outline.md` ([the outline](#the-outline)). What may need doing prints after that,
 * since an agent often reads only [a command's last lines](quietly.ts). First comes how
 * the latest `browser` run on `main` ended ([the browser result](browser.ts)), then each branch it
 * kept, and last why the pull request on the branch you're on can't merge.
 *
 * # Catching up a checkout
 *
 * `pnpm align` merges in fresh clones, so the checkouts beside craftz are left on an old `main`,
 * or on a branch that merged. Once its pull requests merge, `catchUp` brings each one to `main`,
 * pulled, with its merged branches deleted. A checkout with uncommitted changes is kept as it is,
 * as is one on a branch that hasn't merged, or a `main` with commits GitHub's lacks.
 *
 * # The outline
 *
 * `AGENTS.md` imports `outline.md`, which an agent reads when its session starts. The file is
 * ignored by git, and `verify` only checks, so `pnpm outline` writes it, and so does every
 * command that moves a checkout. `pr` writes it before `verify`, and `gone`, `pr --wait` and
 * `catchUp` write it once they're on `main`, with the files that merged.
 * A repository without prose installed has no outline, and is left alone. A failed outline
 * doesn't fail the command, since the branches are already where they should be.
 */
import { execFileSync } from "node:child_process";
import {
  type Check,
  type Pull,
  api,
  checksOn,
  failedCheck,
  pullFrom,
  rerun,
  settledPull,
  squashMerge,
} from "./github.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { finding } from "@amitkaps/markz/rules";
import { capture, ciOnLaptop, readPkg } from "./reference.ts";
import { browserOnMain } from "./browser.ts";
import { LABELS } from "./settings.ts";
import { clear, cleared } from "./temp.ts";

/** Runs a step of `pr` or `gone`, with its output shown. A step that fails stops the command with
 *  one line, since its own output, above it, says why. */
export function step(command: string, ...args: string[]): void {
  try {
    execFileSync(command, args, { stdio: "inherit" });
  } catch (error) {
    // A command that couldn't start, like a missing `gh`, has no status and no output to point to.
    if (typeof (error as { status?: unknown }).status !== "number") throw error;
    const message = `\`${[command, ...args].join(" ")}\` failed, and its output above says why`;
    console.error(finding({ tool: "craftz", level: "error", message }));
    process.exit(1);
  }
}
const run = (...args: string[]): void => step("git", ...args);
const output = (...args: string[]): string => outputIn(".", ...args);
const outputIn = (dir: string, ...args: string[]): string => capture("git", args, dir).trim();

/** Writes `outline.md` in the checkout at `dir` with the prose it installs, if it installs prose. */
export function writeOutline(dir = "."): void {
  const top = outputIn(dir, "rev-parse", "--show-toplevel");
  if (!existsSync(join(top, "node_modules", ".bin", "prose"))) return;
  try {
    execFileSync("pnpm", ["exec", "prose", "outline"], {
      cwd: top,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    console.log("Kept outline.md as it was, since prose outline failed.");
  }
}

/** A merged branch, and the worktree that has it checked out, if one does. */
export interface Gone {
  branch: string;
  worktree?: string;
}

/** A local branch, with the worktree that has it, or none, and its last commit. `goneFrom` names
 *  the branch on GitHub it tracked, once that's gone. */
export interface Tip {
  branch: string;
  worktree: string;
  commit: string;
  goneFrom?: string;
}

/** The branches but `main` in `git for-each-ref`'s tab-separated lines, as branch, upstream
 *  track, worktree, last commit and the upstream's name on its remote. */
export const tipsIn = (refs: string): Tip[] =>
  refs
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([branch]) => branch && branch !== "main")
    .map(([branch = "", track, worktree = "", commit = "", upstream]) => ({
      branch,
      worktree,
      commit,
      ...(track === "[gone]" && upstream && { goneFrom: upstream }),
    }));

/** The branches that `merged` says merged, each with its worktree if it has one. */
export const goneIn = (tips: Tip[], merged: (tip: Tip) => boolean): Gone[] =>
  tips.filter(merged).map(({ branch, worktree }) => (worktree ? { branch, worktree } : { branch }));

/** A pull request that merged, with its branch's name on GitHub and its last commit. */
export interface Merged {
  number: number;
  ref: string;
  head: string;
}

// The pull requests that merged among the 100 closed most recently, or none without `gh`.
function mergedPulls(dir = "."): Merged[] {
  try {
    const closed = api(
      "GET",
      "repos/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100",
      undefined,
      { cwd: dir },
    ) as { number: number; merged_at: string | null; head: { ref: string; sha: string } }[];
    return closed
      .filter((pr) => pr.merged_at)
      .map(({ number, head }) => ({ number, ref: head.ref, head: head.sha }));
  } catch {
    return [];
  }
}

const isAncestor = (commit: string, of: string, dir: string): boolean => {
  try {
    outputIn(dir, "merge-base", "--is-ancestor", commit, of);
    return true;
  } catch {
    return false;
  }
};

/** Whether a pull request in `merged` holds all of `tip`'s work. Its last commit is that pull
 *  request's, or its branch on GitHub is gone and a pull request from there has the commit. A
 *  commit `main` has is left to `main`'s rule. */
export function heldBy(merged: Merged[], tip: Tip, dir = "."): boolean {
  if (merged.some(({ head }) => head === tip.commit)) return true;
  if (!tip.goneFrom || isAncestor(tip.commit, "origin/main", dir)) return false;
  return merged
    .filter(({ ref }) => ref === tip.goneFrom)
    .some(({ number, head }) => {
      // GitHub keeps a pull request's commits here after its branch is deleted.
      outputIn(dir, "fetch", "--quiet", "origin", `refs/pull/${number}/head`);
      return isAncestor(tip.commit, head, dir);
    });
}

// The branches in `dir` that merged, after a fetch, and those kept though GitHub deleted theirs.
function mergedIn(dir: string): { merged: Gone[]; kept: string[] } {
  outputIn(dir, "fetch", "--quiet", "--prune");
  const pulls = mergedPulls(dir);
  const here = outputIn(dir, "rev-parse", "--show-toplevel");
  const tips = tipsIn(
    outputIn(
      dir,
      "for-each-ref",
      "--format=%(refname:short)%09%(upstream:track)%09%(worktreepath)%09%(objectname)%09%(upstream:lstrip=3)",
      "refs/heads",
    ),
  );
  const onMain = ({ commit }: Tip): boolean => isAncestor(commit, "origin/main", dir);
  const merged = goneIn(
    tips,
    (tip) => heldBy(pulls, tip, dir) || ((!tip.worktree || tip.worktree === here) && onMain(tip)),
  );
  const kept = tips
    .filter((tip) => tip.goneFrom && !onMain(tip))
    .map(({ branch }) => branch)
    .filter((branch) => !merged.some((each) => each.branch === branch));
  return { merged, kept };
}

/** @prose
 * # Your pull request
 *
 * `gone` says why the open pull request on the branch you're on can't merge, and the command that
 * moves it on. So nobody has to watch a pull request to find out.
 *
 * It may have a conflict with `main` or a failed check, or be behind `main`, and none of those
 * clears on its own. Outside a package, it may have no `ci`, since only `pnpm pr` posts one, as
 * [pr.ts](pr.ts#verified-on-the-laptop) says. With none of them, it's still on its way, and the next `pnpm pr` waits for it.
 * A draft never merges, so it says that, and never to run `pr`, which turns auto-merge on.
 *
 * Whoever reads this may have started the next change on the branch, uncommitted, as `AGENTS.md`
 * says to. `pr` with the open title would commit it into this pull request, and so would a fix
 * committed by hand. So each way out that changes the branch says to set that work aside first.
 *
 * It says nothing of any other pull request. Several agents may work in one repository, and their
 * pull requests likely share an author, so the checkout is what tells them apart. A list of every
 * stuck one, with its command, would send each agent to fix the same pull request. One whose agent
 * has gone stays as it is, until a person hands it to someone.
 */
const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

/** The command that runs `pr` again on an open pull request, with its title and label. */
export function again(pr: Pick<Pull, "title" | "labels">): string {
  const label = pr.labels.find((name) => LABELS.some((each) => each.name === name));
  return `\`pnpm pr --title ${quoted(pr.title)}${label ? ` --label ${label}` : ""}\``;
}

/** What to do with a next change in the tree before changing a pull request's branch. */
export const ASIDE =
  "If you've started the next change, first set it aside with `git stash --include-untracked`, and bring it back with `git stash pop` after.";

/** What `gone`, `wait` and a wait of `pr`'s say of an open pull request: why it can't merge and
 *  what to run, or only that it hasn't merged yet. */
export function unmerged(
  pr: Pick<Pull, "number" | "title" | "headRefName" | "mergeStateStatus" | "labels" | "draft">,
  checks: Check[],
  laptop = false,
): string {
  const it = `#${pr.number}`;
  const conflicts = pr.mergeStateStatus === "DIRTY";
  const failed = failedCheck(checks);
  const check = failed && (failed.name ?? "a check");
  if (pr.draft) {
    if (conflicts) {
      return `${it} is a draft, and it conflicts with main. ${ASIDE} Merge main in, resolve the conflict, and push to ${pr.headRefName}.`;
    }
    if (check) {
      return `${it} is a draft, and ${check} failed on it. ${ASIDE} Fix it and push to ${pr.headRefName}.`;
    }
    return `${it} is a draft, so nothing merges it. If it should merge, mark it ready for review, as \`gh pr ready ${pr.number}\` does. Someone may be holding it.`;
  }
  if (conflicts) {
    return `${it} conflicts with main, so it gets no ci run. ${ASIDE} Run ${again(pr)}, resolve the conflict it stops at, commit, and run it again.`;
  }
  if (failed?.run) {
    return `${check} couldn't start on ${it}. GitHub Actions does that during an outage, as https://www.githubstatus.com says. Once it's up, run \`pnpm gone\`, which starts it again.`;
  }
  if (check) {
    return `${failed.name ?? "A check"} failed on ${it}. ${ASIDE} Fix it, then run ${again(pr)}.`;
  }
  if (laptop && !checks.some((each) => each.name === "ci")) {
    return `${it} has no ci, since nothing verified its last commit, so it can't merge. ${ASIDE} Run ${again(pr)} on ${pr.headRefName}, which verifies it, posts ci and merges it.`;
  }
  if (pr.mergeStateStatus === "BEHIND") {
    return `${it} is behind main, so it can't merge. ${ASIDE} Run ${again(pr)}.`;
  }
  return `${it} hasn't merged yet. \`pnpm pr\` with the next title waits for it.`;
}

/** What `gone` says after it starts again the checks that couldn't start on a pull request,
 *  `refused` being those GitHub wouldn't run again. A new commit starts every workflow, as its
 *  push is an event they all take. */
export function restarted(
  pr: Pick<Pull, "number" | "headRefName">,
  stalled: Check[],
  refused: Check[],
): string {
  const names = (checks: Check[]): string =>
    checks.map((check) => check.name ?? "a check").join(" and ");
  const ran = stalled.filter((check) => !refused.includes(check));
  const said = ran.length
    ? `${names(ran)} couldn't start on #${pr.number}, so ${ran.length > 1 ? "they run" : "it runs"} again. If ${ran.length > 1 ? "they" : "it"} can't start again, GitHub Actions may be down, as https://www.githubstatus.com says, and \`pnpm gone\` starts ${ran.length > 1 ? "them" : "it"} once more.`
    : "";
  if (!refused.length) return said;
  const push = `GitHub won't run ${names(refused)} on #${pr.number} again, so push a new commit to ${pr.headRefName}, which starts every workflow, as \`git commit --allow-empty -m 'Run the checks again' && git push\` does.`;
  return said ? `${said} ${push}` : push;
}

// Merges the open pull request of `branch` once its checks pass, or returns where it stands, for
// `gone` to say last. Without `gh`, or with no pull request, it does nothing.
function mergeReady(branch: string): string | undefined {
  let pr: Pull | undefined;
  try {
    pr = pullFrom(branch);
    if (pr?.state === "OPEN") pr = settledPull(pr.number);
  } catch {
    return undefined;
  }
  if (pr?.state !== "OPEN") return undefined;
  // A draft whose checks passed reads as clean, and GitHub refuses to merge it.
  if (pr.mergeStateStatus === "CLEAN" && !pr.draft) {
    try {
      squashMerge(pr.number);
      console.log(`Merged #${pr.number}, whose checks had passed.`);
      return undefined;
    } catch {
      // A merge GitHub refuses, or one that lost a race, leaves the pull request to auto-merge.
    }
  }
  try {
    const checks = checksOn(pr.headRefOid);
    const stalled = checks.flatMap((check) => (check.run ? [{ ...check, run: check.run }] : []));
    if (stalled.length) {
      // Unlike `wait`, `gone` acts, as it merges. A rerun while Actions is still down fails to
      // start again, and the next `gone` starts it again. GitHub refuses to rerun some, like one
      // it lists without a job, and only the error for that run is expected here.
      const refused: Check[] = [];
      for (const check of stalled) {
        try {
          rerun(check.run);
        } catch {
          refused.push(check);
        }
      }
      return restarted(pr, stalled, refused);
    }
    return unmerged(pr, checks, ciOnLaptop(readPkg(".")));
  } catch (error) {
    return `#${pr.number} hasn't merged yet, and its checks weren't read. ${(error as Error).message}`;
  }
}

/** @prose
 * # Commits on main
 *
 * Nobody pushes to `main`, so a commit that GitHub's `main` lacks never reaches anyone from there.
 * It may still be the only copy of someone's work, so a pull moves it aside and keeps it.
 *
 * The commits go to a branch, `main-kept-<commit>`, `main` is set to GitHub's, and the pull says
 * the branch's name. Uncommitted changes stay in the tree, and the pull stops where the move would
 * overwrite one.
 *
 * `gone` and `pr --wait` pull this way, since whoever ran them reads what moved. A plain
 * `git pull` failed on such a `main`, or made a merge commit on it, as `pull.rebase` said.
 * [`catchUp`](#catching-up-a-checkout) keeps it as it is, since nobody's working in that checkout.
 */
/** Pulls `main`, checked out in `dir`, and returns the branch its own commits moved to, if it had
 *  any. */
export function pullMain(dir = "."): string | undefined {
  const at = dir === "." ? [] : ["-C", dir];
  const move = (...args: string[]): void => run(...at, ...args);
  move("fetch", "--quiet", "--prune");
  if (outputIn(dir, "rev-list", "--count", "origin/main..HEAD") === "0") {
    move("merge", "--quiet", "--ff-only", "origin/main");
    return undefined;
  }
  const head = outputIn(dir, "rev-parse", "HEAD");
  const kept = `main-kept-${head.slice(0, 8)}`;
  // A run that stopped at the reset below has made the branch already.
  if (!outputIn(dir, "branch", "--list", kept, "--contains", head)) {
    move("branch", "--no-track", kept);
  }
  move("reset", "--quiet", "--keep", "origin/main");
  console.log(`main had commits GitHub's lacks. They're on ${kept} now, and main is GitHub's.`);
  return kept;
}

/** The line that names each branch `gone` kept though GitHub deleted its own, with the command
 *  that deletes them all. How to check one first is in its usage, which `craftz help gone` prints. */
export function keptLine(kept: string[]): string | undefined {
  if (!kept.length) return undefined;
  const one = kept.length === 1;
  const names = one ? kept[0] : `${kept.slice(0, -1).join(", ")} and ${kept.at(-1)}`;
  const [its, theirs, them] = one
    ? ["its branch", "its last commit", "it"]
    : ["their branches", "their last commits", "them"];
  return `Kept ${names}, since GitHub deleted ${its} but no merged pull request holds ${theirs}. \`pnpm craftz help gone\` says how to check ${them}, and \`git branch -D ${kept.join(" ")}\` deletes ${them}.`;
}

/** The lines `gone` ends with, the one most likely to need doing last. */
export const ending = (browser: string | undefined, kept?: string, standing?: string): string[] =>
  [browser, kept, standing].filter((line) => line !== undefined);

/** Deletes each local branch that merged, and pulls `main` when it's on it. With `others`, the branch you're on stays, and a
 *  run that deletes nothing prints nothing. */
export function gone({ others = false } = {}): void {
  for (const line of cleared(clear())) console.log(line);
  const current = output("branch", "--show-current");
  const standing = others || current === "main" ? undefined : mergeReady(current);
  const { merged, kept } = mergedIn(".");
  const branches = merged.filter(({ branch }) => !(others && branch === current));
  const leaving = branches.some(({ branch }) => branch === current);
  if (leaving) run("switch", "--quiet", "main");
  if (leaving || (!others && current === "main")) pullMain();
  const top = output("rev-parse", "--show-toplevel");
  for (const { branch, worktree } of branches) {
    if (worktree && worktree !== top) {
      try {
        outputIn(".", "worktree", "remove", worktree);
      } catch {
        console.log(`Kept ${branch}, with its worktree at ${worktree}.`);
        continue;
      }
    }
    run("branch", "--delete", "--force", branch);
  }
  if (!branches.length && !others) console.log("No merged branches to delete.");
  if (!others) {
    writeOutline();
    for (const line of ending(browserOnMain(), keptLine(kept), standing)) console.log(line);
  }
}

/** What `catchUp` does with a checkout: why it's kept as it is, or `undefined` to bring it to
 *  `main`. */
export function keptBecause(changes: string, current: string, merged: Gone[]): string | undefined {
  if (changes) return "kept, with uncommitted changes";
  if (current && current !== "main" && !merged.some(({ branch }) => branch === current)) {
    return `kept, on ${current}, which hasn't merged`;
  }
  return undefined;
}

/** Brings the checkout in `dir` to `main`, pulled, with its merged branches deleted, unless
 *  `keptBecause` keeps it. Says what it did, in a few words. */
export function catchUp(dir: string): string {
  const { merged } = mergedIn(dir);
  const current = outputIn(dir, "branch", "--show-current");
  const kept = keptBecause(outputIn(dir, "status", "--porcelain"), current, merged);
  if (kept) return kept;
  if (current !== "main") outputIn(dir, "switch", "--quiet", "main");
  try {
    outputIn(dir, "pull", "--quiet", "--ff-only", "--prune");
  } catch {
    return "kept, with commits on main that GitHub's lacks";
  }
  const top = outputIn(dir, "rev-parse", "--show-toplevel");
  let deleted = 0;
  for (const { branch, worktree } of merged) {
    try {
      if (worktree && worktree !== top) outputIn(dir, "worktree", "remove", worktree);
      outputIn(dir, "branch", "--delete", "--force", branch);
      deleted++;
    } catch {
      // A worktree with changes keeps its branch, as `gone` keeps it.
    }
  }
  writeOutline(dir);
  const branches = deleted === 1 ? "1 merged branch" : `${deleted} merged branches`;
  return deleted ? `on main, pulled, ${branches} deleted` : "on main, pulled";
}
