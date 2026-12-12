/** @prose
 * # Watching a pull request
 *
 * `craftz wait` watches the open pull request on the branch you're on until it merges, or until it
 * needs you. Claude Code runs it in the background when a turn ends, so no agent has to remember
 * to, and wakes the agent only for a pull request that someone should look at.
 *
 * A rule in `AGENTS.md` to wait was skipped in about half the sessions measured, and an agent
 * rarely knows which change is its last. The hook is in the reference's
 * [settings](../reference/.claude/settings.json). It runs at the end of a turn, so it sees a pull
 * request however it was opened, by `pr` or by a GitHub tool.
 *
 * It watches only the branch you're on, which is what makes a pull request yours. It notes the
 * number at the start, so the checkout can move on while it runs.
 *
 * # It only reports
 *
 * It changes nothing, on GitHub or in the checkout. Auto-merge, which [`pr`](pr.ts) turns on,
 * merges a pull request, and so does [`gone`](gone.ts). `pr` updates one that's behind and runs
 * `verify` on the result. A watch that wrote too would race a running `pr`, and could act on a
 * pull request someone is holding. The price is a turn of the agent's for a branch that's behind.
 *
 * Two readings mislead. A pull request reads as behind its own merge for a moment, so behind, or
 * ready with auto-merge off, is believed the second time in a row. So is one with no `ci` outside a
 * package, since `pr` posts it a moment after the push. And a draft whose checks
 * passed reads as ready, though nothing can merge it. So a draft's watch ends once its checks
 * finish, and says nothing unless one failed or it conflicts.
 *
 * A failed check wakes it even where the pull request may still merge, as with a check the ruleset
 * doesn't require, since someone should see it.
 *
 * It stops after 25 minutes, which also covers one blocked for a reason it can't name. The hook's
 * own time limit is longer, so the watch ends itself and says why. It asks GitHub a few hundred
 * times, so one call that fails says little, and waking for it gives an agent nothing to do.
 * Three failures in a row end the watch, with the last one's message.
 *
 * Fixing what stopped it, and noticing two branches stacked on each other, are out of scope.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { finding } from "@amitkaps/markz/rules";
import { again, ASIDE, unmerged } from "./gone.ts";
import { type Check, type Pull, checksOn, failedCheck, pullFrom, pullNumber } from "./github.ts";
import { type Next, nextOf, timingOf } from "./pr.ts";
import { capture, ciOnLaptop, readPkg } from "./reference.ts";
import { running } from "./temp.ts";

const PAUSE = 10_000;
const LIMIT = 25 * 60 * 1000;
const MISSES = 3;

/** A pull request with the checks on its last commit. */
/** A pull request as a watch reads it. `laptop` is a repository whose `ci` only `pnpm pr` posts. */
export type Watched = Pull & { checks: Check[]; laptop?: boolean };

/** What a watch asks of GitHub and the clock. */
export interface Github {
  read(): Watched;
  pause(): Promise<void>;
  now(): number;
}

/** Why a watch stopped for the agent. */
export type Need =
  | "closed"
  | "conflict"
  | "failed"
  | "auto-merge-off"
  | "behind"
  | "unverified"
  | "slow"
  | "error";

/** How a watch ended. `head` is the commit it ended on. */
export type Outcome =
  | { kind: "merged"; timing: string }
  | { kind: "draft" }
  | { kind: "needs"; what: Need; head: string; words: string };

/** What one reading of a pull request says: it ended, it needs the agent, or it's still waiting,
 *  with what it was seen waiting on. */
type Reading =
  | { kind: "merged"; timing: string }
  | { kind: "draft" }
  | { kind: "needs"; what: Need; words: string }
  | { kind: "waiting"; seen: Need | undefined };

/** Why a pull request that's ready or behind won't merge by itself, in words. */
function heldWords(seen: Need, next: Next, pr: Watched): string {
  if (seen === "unverified") return unmerged(pr, pr.checks, true);
  if (seen === "behind") {
    return `#${pr.number} is behind main, which auto-merge doesn't fix. If you've started the next change, carry on, since its \`pnpm pr\` updates this one first. Otherwise run ${again(pr)}.`;
  }
  return `#${pr.number} is ${next === "update" ? "behind main" : "ready"}, but auto-merge is off, so it won't merge by itself. Someone may be holding it. ${ASIDE} If it should merge, run ${again(pr)}, which turns auto-merge on.`;
}

/** What `pr` says, read once, given what the reading before it was seen waiting on. */
function readingOf(pr: Watched, last: Need | undefined): Reading {
  const state = { ...pr, statusCheckRollup: pr.checks };
  const next = nextOf(state);
  if (next === "merged") return { kind: "merged", timing: timingOf(state) };
  if (next === "closed") {
    return { kind: "needs", what: "closed", words: `#${pr.number} was closed without merging.` };
  }
  if (next === "conflict") {
    return { kind: "needs", what: "conflict", words: unmerged(pr, pr.checks) };
  }
  // A pull request behind `main` may have a failed check too, which `next` doesn't say.
  if (failedCheck(pr.checks)) {
    return { kind: "needs", what: "failed", words: unmerged(pr, pr.checks) };
  }
  if (pr.draft) {
    // Nothing merges a draft, so with its checks finished there's nothing left to see.
    const finished = pr.checks.length > 0 && pr.checks.every((check) => check.conclusion);
    return finished ? { kind: "draft" } : { kind: "waiting", seen: undefined };
  }
  let seen: Need | undefined;
  if (pr.laptop && !pr.checks.some((check) => check.name === "ci")) seen = "unverified";
  else if (next === "update" || next === "merge") {
    if (!pr.autoMerge) seen = "auto-merge-off";
    else if (next === "update") seen = "behind";
  }
  if (seen && seen === last) return { kind: "needs", what: seen, words: heldWords(seen, next, pr) };
  return { kind: "waiting", seen };
}

/** Watches `start` until it merges or needs the agent. */
export async function watch(start: Pull, github: Github): Promise<Outcome> {
  const { number, headRefName: branch } = start;
  const end = github.now() + LIMIT;
  let head = start.headRefOid;
  let last: Need | undefined;
  let draft = start.draft;
  let misses = 0;
  const needs = (what: Need, words: string): Outcome => ({
    kind: "needs",
    what,
    head,
    words: `On ${branch}: ${words}`,
  });
  for (;;) {
    // A push a moment ago may not have reached the pull request, so the first look waits too.
    await github.pause();
    let pr: Watched;
    try {
      pr = github.read();
    } catch (error) {
      if (++misses < MISSES) continue;
      return needs("error", `Watching #${number} stopped. ${(error as Error).message}`);
    }
    misses = 0;
    head = pr.headRefOid;
    draft = pr.draft;
    const reading = readingOf(pr, last);
    if (reading.kind === "needs") return needs(reading.what, reading.words);
    if (reading.kind !== "waiting") return reading;
    last = reading.seen;
    if (github.now() >= end) {
      if (draft) return { kind: "draft" };
      return needs(
        "slow",
        `#${number} is still open after ${LIMIT / 60_000} minutes. \`pnpm gone\` says where it stands.`,
      );
    }
  }
}

/** Takes the watch that `file` records, unless a running process has it. */
export function claim(file: string): boolean {
  try {
    writeFileSync(file, String(process.pid), { flag: "wx" });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const holder = Number(readFileSync(file, "utf8"));
  if (holder > 0 && running(holder)) return false;
  writeFileSync(file, String(process.pid));
  return true;
}

const toldIn = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return "";
  }
};

/** Whether `problem` differs from the last one `file` recorded, which it then records. */
export function firstTime(file: string, problem: string): boolean {
  if (toldIn(file) === problem) return false;
  writeFileSync(file, problem);
  return true;
}

/** @prose
 * # As a hook
 *
 * `--hook` is how Claude Code runs it. The exit code is what Claude Code reads, and 2 wakes the
 * agent with what was printed to standard error. So the hook runs it with
 * `pnpm --reporter=silent`, which keeps pnpm's own lines out of that.
 *
 * A turn ends often, and a wake is itself a turn. So one process watches a pull request at a
 * time, and each problem is told once for each commit. An agent that asked a person instead of
 * fixing it isn't woken again until the branch changes. Both are recorded in the checkout's git
 * folder. A turn on a branch with no open pull request ends it at once.
 *
 * It runs where Claude is working, so an agent in a worktree has that worktree's branch watched.
 */
/** Runs `craftz wait` and returns its exit code. */
export async function wait(hook: boolean): Promise<number> {
  const say = (message: string): void => {
    if (!hook) console.log(message);
  };
  const branch = capture("git", ["branch", "--show-current"]).trim();
  let found: Pull | undefined;
  if (branch && branch !== "main") {
    try {
      found = pullFrom(branch);
    } catch (error) {
      console.error(finding({ tool: "craftz", level: "error", message: (error as Error).message }));
      return 1;
    }
  }
  if (found?.state !== "OPEN") {
    say(`No open pull request on ${branch || "a detached commit"}.`);
    return 0;
  }
  const file = capture("git", ["rev-parse", "--git-path", `craftz-wait-${found.number}`]).trim();
  if (!claim(`${file}.watching`)) {
    say(`#${found.number} is already watched.`);
    return 0;
  }
  say(`Watching #${found.number}, "${found.title}".`);
  const { number } = found;
  let outcome: Outcome;
  try {
    outcome = await watch(found, {
      read: () => {
        const pr = pullNumber(number);
        return { ...pr, checks: checksOn(pr.headRefOid), laptop: ciOnLaptop(readPkg(".")) };
      },
      pause: () => new Promise((resolve) => setTimeout(resolve, PAUSE)),
      now: Date.now,
    });
  } finally {
    rmSync(`${file}.watching`, { force: true });
  }
  if (outcome.kind === "merged") {
    say(`#${number} merged${outcome.timing && `, ${outcome.timing}`}.`);
    return 0;
  }
  if (outcome.kind === "draft") {
    say(`#${number} is a draft, so nothing will merge it.`);
    return 0;
  }
  if (hook && !firstTime(`${file}.told`, `${outcome.head} ${outcome.what}`)) return 0;
  console.error(outcome.words);
  return hook ? 2 : 1;
}
