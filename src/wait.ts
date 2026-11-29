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
 * number at the start, so the checkout can move on while it runs, and it never touches the
 * checkout. [`gone`](gone.ts) does that.
 *
 * What it won't do keeps it inside what GitHub's auto-merge would have done, at a bounded cost:
 *
 * - **Auto-merge off.** It neither updates nor merges, since someone may be holding it.
 * - **Updates.** It stops after three. Pull requests waiting together put each other behind, and
 *   each update is another CI run.
 * - **Time.** It stops after 25 minutes, which also covers one blocked for a reason it can't name.
 *   The hook's own time limit is longer, so the watch ends itself and says why.
 * - **Errors.** A call to GitHub that fails ends the watch with its message, with no retry.
 *
 * Fixing what stopped it, and noticing two branches stacked on each other, are out of scope.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { finding } from "@amitkaps/markz/rules";
import { again, unmerged } from "./gone.ts";
import { type Check, type Pull, checksOn, pullFrom, pullNumber } from "./github.ts";
import { move, nextOf, timingOf } from "./pr.ts";
import { capture } from "./reference.ts";
import { running } from "./temp.ts";

const PAUSE = 10_000;
const LIMIT = 25 * 60 * 1000;
const UPDATES = 3;

/** A pull request with the checks on its last commit. */
export type Watched = Pull & { checks: Check[] };

/** What a watch asks of GitHub and the clock. */
export interface Github {
  read(): Watched;
  act(next: "update" | "merge", number: number): void;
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
  | { kind: "needs"; what: Need; head: string; words: string };

/** Watches `start` until it merges or needs the agent. */
export async function watch(start: Pull, github: Github): Promise<Outcome> {
  const { number, headRefName: branch } = start;
  const end = github.now() + LIMIT;
  let head = start.headRefOid;
  let updates = 0;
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
      if (next === "merged") return { kind: "merged", timing: timingOf(state, updates) };
      if (next === "closed") return needs("closed", `#${number} was closed without merging.`);
      if (next === "conflict") return needs("conflict", unmerged(pr, pr.checks));
      if (next === "update" || next === "merge") {
        if (!pr.autoMerge) {
          const is = next === "update" ? "behind main" : "ready";
          return needs(
            "auto-merge-off",
            `#${number} is ${is}, but auto-merge is off, so it's left as it is. If it should merge, run ${again(pr)}, which turns it on. Someone may be holding it.`,
          );
        }
        if (next === "update" && updates === UPDATES) {
          return needs(
            "behind",
            `#${number} is still behind main after ${UPDATES} updates. Run ${again(pr)} once main is quieter.`,
          );
        }
        if (next === "update") updates++;
        github.act(next, number);
      } else if (next !== "ask") {
        return needs("failed", unmerged(pr, pr.checks));
      }
    } catch (error) {
      return needs("error", `Watching #${number} stopped. ${(error as Error).message}`);
    }
    if (github.now() >= end) {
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

/** Whether the last problem `file` recorded is `head` falling behind after every update. */
export const gaveUp = (file: string, head: string): boolean => toldIn(file) === `${head} behind`;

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
 * A commit it gave up on as behind isn't watched again. A new watch would update it three more
 * times at the end of every turn.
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
  if (hook && gaveUp(`${file}.told`, found.headRefOid)) return 0;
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
      act: (next) => void move(next, number),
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
  if (hook && !firstTime(`${file}.told`, `${outcome.head} ${outcome.what}`)) return 0;
  console.error(outcome.words);
  return hook ? 2 : 1;
}
