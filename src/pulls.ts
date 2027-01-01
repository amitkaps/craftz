/** @prose
 * # The pull requests
 *
 * Each repository's changes go to GitHub as a pull request from a branch named `align`, which a
 * later run updates rather than opening a second one. The run then waits for each to merge.
 */
import { CRAFTZ, ciOnLaptop, onMain, pkgIn, readPkg } from "./reference.ts";
// `pnpm pr`'s merge of `main`, named apart from `gone`'s `catchUp`, which pulls a checkout.
import { catchUp as mergeMain } from "./pr.ts";
import { autoMerge, failedCheck } from "./github.ts";
import { moveLine } from "./report.ts";
import { type State, depsOf, run, sh } from "./clone.ts";
import { object, text } from "./readers.ts";
import { CHECKS } from "./github.ts";

const PR = object({ state: text, mergeStateStatus: text, statusCheckRollup: CHECKS });

/** Opens the pull request for a clone that `verify` passed, or updates the one already open. */
export async function open(state: State): Promise<void> {
  const { dir, log } = state;
  const pkg = readPkg(dir);
  const body = [
    "Brings this repository in line with craftz's rules, from `pnpm align`.",
    "",
    ...[...state.moved.map(moveLine), ...state.files].map((line) => `- ${line}`),
    ...(state.review.length
      ? ["", "Left for review:", "", ...state.review.map((line) => `- ${line}`)]
      : []),
    "",
    "`verify` passed on this branch before it was pushed.",
  ].join("\n");
  await sh(dir, log, "git", "checkout", "-b", "align");
  await sh(dir, log, "git", "add", "-A");
  await sh(dir, log, "git", "commit", "-m", "Align with craftz", "--quiet");
  await sh(dir, log, "git", "push", "--force", "-u", "origin", "align", "--quiet");
  let url: string;
  try {
    const label = pkg.private ? [] : ["--label", "internal"];
    url = await sh(
      dir,
      log,
      "gh",
      "pr",
      "create",
      "--title",
      "Align with craftz",
      "--body",
      body,
      ...label,
    );
  } catch {
    url = await sh(dir, log, "gh", "pr", "view", "align", "--json", "url", "-q", ".url");
    await sh(dir, log, "gh", "pr", "edit", "align", "--body", body);
  }
  state.pr = url.trim();
  autoMerge(Number(state.pr.split("/").pop()), { cwd: dir });
}

/** @prose
 * # Waiting for the merges
 *
 * A run ends when its pull requests have merged, so `main` holds what its report says. Each
 * prints a dot as it merges, and one that doesn't is listed after.
 *
 * It asks GitHub every ten seconds, as `pnpm pr --wait` does. A check counts by its latest run,
 * since adding a label starts a new run that cancels the old one. One that's ready is merged, as
 * `pnpm pr --wait` does. One that falls behind `main` merges it in its clone and runs `fix` before
 * the push, as `pnpm pr` does, since a merge on GitHub runs no fix. The report after says so, since
 * that update's CI is the wait that's left. A pull request that fails or closes is reported and not waited for.
 *
 * One that conflicts with `main` is never merged, so it isn't waited for either. When `main`
 * already installs the craftz it moves to, another pull request moved the repository while the
 * run did, like one opened by hand. Its own is closed then, and the report says so rather than
 * counting a failure. Any other conflict fails the repository, to be read by hand.
 */
// The craftz that `main` installs, read from GitHub, since the clone is from before the run. A
// `main` that can't be read installs none.
async function craftzOnMain(repo: string): Promise<string | undefined> {
  try {
    return depsOf(pkgIn((await onMain(repo, "package.json")).text))[CRAFTZ];
  } catch {
    return undefined;
  }
}

/**
 * Merges `main` into the branch in its clone, with `pnpm pr`'s step, and runs `fix` before pushing,
 * as `pnpm pr` does. A merge on GitHub runs no fix, so a record that `main` lowered meanwhile, like
 * code health's, failed CI. A conflict leaves the branch as it was, for GitHub to report as one.
 */
async function updateAlign(state: State, url: string): Promise<void> {
  const { dir, log } = state;
  const caught = mergeMain(dir);
  if ("conflicts" in caught) {
    await sh(dir, log, "git", "merge", "--abort");
    throw new Error(`${caught.from} conflicts in ${caught.conflicts.join(", ")}`);
  }
  await sh(dir, log, "pnpm", "install");
  // What fix leaves for a hand is CI's to report, so the branch moves either way.
  await sh(dir, log, "pnpm", "run", "fix").catch(() => undefined);
  await sh(dir, log, "git", "add", "-A");
  if ((await sh(dir, log, "git", "status", "--porcelain")).trim())
    await sh(dir, log, "git", "commit", "--quiet", "-m", "Run fix on main's changes");
  // Outside a package, `verify` is CI, so it runs again on what merged in before it's pushed.
  if (ciOnLaptop(readPkg(dir))) await sh(dir, log, "pnpm", "run", "verify");
  // A pull request that merged meanwhile would have its branch pushed again, so it's asked first.
  const { stdout } = await run("gh", ["pr", "view", url, "--json", "state", "-q", ".state"]);
  if (stdout.trim() !== "OPEN") return;
  await sh(dir, log, "git", "push", "--quiet", "origin", "align");
}

/** Waits for a pull request to merge, and says why where it won't. */
export async function merge(state: State): Promise<string | undefined> {
  const url = state.pr ?? "";
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    const { stdout } = await run("gh", [
      "pr",
      "view",
      url,
      "--json",
      "state,mergeStateStatus,statusCheckRollup",
    ]);
    const pr = PR(JSON.parse(stdout), url);
    if (pr.state === "MERGED") return undefined;
    if (pr.state === "CLOSED") return `${url} was closed without merging`;
    if (pr.mergeStateStatus === "BEHIND") {
      // A pull request that's merging reads as behind its own merge for a moment, so a failed update
      // only means asking again.
      await updateAlign(state, url).then(
        () => (state.updates = (state.updates ?? 0) + 1),
        () => undefined,
      );
      continue;
    }
    if (pr.mergeStateStatus === "DIRTY") {
      const want = state.moved.find((move) => move.name === CRAFTZ)?.to;
      if (!want || (await craftzOnMain(state.repo)) !== want) {
        return `${url} conflicts with main`;
      }
      const comment = `main already installs craftz ${want}, from another pull request.`;
      await run("gh", ["pr", "close", url, "--delete-branch", "--comment", comment]);
      state.superseded = true;
      return undefined;
    }
    if (pr.mergeStateStatus === "CLEAN") {
      // As in `pnpm pr --wait`, it merges a pull request that's ready rather than wait on auto-merge.
      await run("gh", ["pr", "merge", url, "--squash"]).catch(() => undefined);
      continue;
    }
    const bad = failedCheck(pr.statusCheckRollup);
    if (bad) return `${bad.name ?? "a check"} failed on ${url}`;
  }
}
