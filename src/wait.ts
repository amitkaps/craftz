/** @prose
 * # Watching a pull request
 *
 * `craftz wait` watches the open pull request on the branch you're on until it merges, or until it
 * needs you. Claude Code runs it in the background when a turn ends, so no agent has to remember
 * to, and wakes the agent only for a pull request that can't merge by itself.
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
 * ready with auto-merge off, is believed the second time in a row. And a draft whose checks
 * passed reads as ready, though nothing can merge it. So a draft's watch ends once its checks
 * finish, and says nothing unless one failed or it conflicts.
 *
 * It stops after 25 minutes, which also covers one blocked for a reason it can't name. The hook's
 * own time limit is longer, so the watch ends itself and says why. A call to GitHub that fails
 * ends it with the message, with no retry.
 *
 * Fixing what stopped it, and noticing two branches stacked on each other, are out of scope.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { finding } from "@amitkaps/markz/rules";
import { again, unmerged } from "./gone.ts";
import { type Check, type Pull, checksOn, failedCheck, pullFrom, pullNumber } from "./github.ts";
import { nextOf, timingOf } from "./pr.ts";
import { capture } from "./reference.ts";
import { running } from "./temp.ts";

const PAUSE = 10_000;
const LIMIT = 25 * 60 * 1000;

/** A pull request with the checks on its last commit. */
export type Watched = Pull & { checks: Check[] };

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
  | "slow"
  | "error";

/** How a watch ended. `head` is the commit it ended on. */
export type Outcome =
  | { kind: "merged"; timing: string }
  | { kind: "draft" }
  | { kind: "needs"; what: Need; head: string; words: string };

/** Watches `start` until it merges or needs the agent. */
export async function watch(start: Pull, github: Github): Promise<Outcome> {
  const { number, headRefName: branch } = start;
  const end = github.now() + LIMIT;
  let head = start.headRefOid;
  let last: Need | undefined;
  let draft = start.draft;
  const needs = (what: Need, words: string): Outcome => ({
    kind: "needs",
    what,
    head,
    words: `On ${branch}: ${words}`,
  });
  for (;;) {
    // A push a moment ago may not have reached the pull request, so the first look waits too.
    await github.pause();
    try {
      const pr = github.read();
      head = pr.headRefOid;
      const state = { ...pr, statusCheckRollup: pr.checks };
      const next = nextOf(state);
      if (next === "merged") return { kind: "merged", timing: timingOf(state) };
      if (next === "closed") return needs("closed", `#${number} was closed without merging.`);
      draft = pr.draft;
      // A ready one may still merge with a check that failed, if that check isn't required.
      const failed = next === "merge" ? undefined : failedCheck(pr.checks);
      if (next === "conflict" || failed) {
        const what = next === "conflict" ? "conflict" : "failed";
        // `pr` would turn auto-merge on, which a draft is held back from.
        if (!draft) return needs(what, unmerged(pr, pr.checks));
        const wrong = failed
          ? `${failed.name ?? "a check"} failed on it`
          : "it conflicts with main";
        return needs(what, `#${number} is a draft, and ${wrong}. Fix it and push to ${branch}.`);
      }
      let seen: Need | undefined;
      if (draft) {
        // Nothing merges a draft, so with its checks finished there's nothing left to see.
        if (pr.checks.length && pr.checks.every((check) => check.conclusion)) {
          return { kind: "draft" };
        }
      } else if (next === "update" || next === "merge") {
        if (!pr.autoMerge) seen = "auto-merge-off";
        else if (next === "update") seen = "behind";
      }
      if (seen && seen === last) {
        const words =
          seen === "behind"
            ? `#${number} is behind main, which auto-merge doesn't fix. If you've started the next change, carry on, since its \`pnpm pr\` updates this one first. Otherwise run ${again(pr)}.`
            : `#${number} is ${next === "update" ? "behind main" : "ready"}, but auto-merge is off, so it won't merge by itself. If it should, run ${again(pr)}, which turns it on. Someone may be holding it.`;
        return needs(seen, words);
      }
      last = seen;
    } catch (error) {
      return needs("error", `Watching #${number} stopped. ${(error as Error).message}`);
    }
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
        return { ...pr, checks: checksOn(pr.headRefOid) };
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
