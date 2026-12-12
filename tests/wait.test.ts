/** @prose
 * # The watch's test
 *
 * Holds `craftz wait` to when it wakes the agent, with GitHub and the clock passed in. So each way a
 * watch ends runs in no time, and without a pull request.
 */
import { tmp } from "./temp.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { claim, firstTime, type Github, type Watched, watch } from "../src/wait.ts";

const pull = (more: Partial<Watched> = {}): Watched => ({
  number: 7,
  title: "The change",
  url: "https://example.invalid/7",
  state: "OPEN",
  mergeStateStatus: "BLOCKED",
  headRefOid: "a1",
  headRefName: "the-change",
  labels: ["fixed"],
  autoMerge: true,
  draft: false,
  checks: [],
  ...more,
});

// A GitHub that answers with `states` in turn, then the last of them again, and a clock that each
// pause moves on by ten seconds.
function github(...states: Watched[]): Github {
  let time = 0;
  let at = 0;
  return {
    read: () => states[Math.min(at++, states.length - 1)] ?? pull(),
    pause: async () => void (time += 10_000),
    now: () => time,
  };
}

const failed = [{ name: "ci", conclusion: "FAILURE" }];
const passed = [{ name: "ci", conclusion: "SUCCESS" }];
const running = [{ name: "ci" }];

test("a watch waits while auto-merge merges the pull request", async () => {
  const clean = pull({ mergeStateStatus: "CLEAN", checks: passed });
  const it = github(pull(), clean, clean, clean, pull({ state: "MERGED", autoMerge: false }));
  expect(await watch(pull(), it)).toMatchObject({ kind: "merged" });
});

test.each([
  ["conflict", pull({ mergeStateStatus: "DIRTY" }), "conflicts with main"],
  ["failed", pull({ checks: failed }), "ci failed on #7"],
  ["failed", pull({ mergeStateStatus: "BEHIND", checks: failed }), "ci failed on #7"],
  ["closed", pull({ state: "CLOSED" }), "closed without merging"],
  ["behind", pull({ mergeStateStatus: "BEHIND" }), "is behind main"],
  ["auto-merge-off", pull({ mergeStateStatus: "CLEAN", autoMerge: false }), "auto-merge is off"],
  ["auto-merge-off", pull({ mergeStateStatus: "BEHIND", autoMerge: false }), "auto-merge is off"],
])("a watch wakes the agent on %s", async (what, state, words) => {
  const outcome = await watch(pull(), github(state));
  expect(outcome).toMatchObject({ kind: "needs", what });
  expect(outcome.kind === "needs" && outcome.words).toContain(words);
  expect(outcome.kind === "needs" && outcome.words).toContain("the-change");
});

// The next change may be in the tree, uncommitted, and `pr` commits all of it.
test.each([
  pull({ mergeStateStatus: "DIRTY" }),
  pull({ checks: failed }),
  pull({ mergeStateStatus: "CLEAN", autoMerge: false }),
])("a wake that says to change the branch says to set new work aside first", async (state) => {
  const outcome = await watch(pull(), github(state));
  const words = outcome.kind === "needs" ? outcome.words : "";
  expect(words).toContain("git stash --include-untracked");
});

// Outside a package only `pnpm pr` posts `ci`, a moment after it pushes.
test("outside a package, a pull request with no ci wakes the agent the second time, to run pr", async () => {
  const bare = pull({ laptop: true, mergeStateStatus: "BLOCKED" });
  const outcome = await watch(pull(), github(bare));
  expect(outcome).toMatchObject({ kind: "needs", what: "unverified" });
  expect(outcome.kind === "needs" && outcome.words).toContain("has no ci");
  expect(outcome.kind === "needs" && outcome.words).toContain("pnpm pr --title 'The change'");
  const posted = pull({ laptop: true, mergeStateStatus: "CLEAN", checks: passed });
  const merged = pull({ state: "MERGED" });
  expect(await watch(pull(), github(bare, posted, merged))).toMatchObject({ kind: "merged" });
  // A package's waits for GitHub Actions to start its `ci`.
  expect(await watch(pull(), github(pull(), pull(), merged))).toMatchObject({ kind: "merged" });
});

// A pull request reads as behind its own merge for a moment, and one being merged by hand as ready.
test("one reading of behind, or of ready with auto-merge off, wakes nobody", async () => {
  const it = github(
    pull({ mergeStateStatus: "BEHIND" }),
    pull(),
    pull({ mergeStateStatus: "CLEAN", autoMerge: false }),
    pull({ state: "MERGED" }),
  );
  expect(await watch(pull(), it)).toMatchObject({ kind: "merged" });
});

// GitHub reports a draft whose checks passed as clean, though nothing can merge it.
test.each(["CLEAN", "BEHIND", "DRAFT"])(
  "a draft that reads %s ends the watch quietly",
  async (status) => {
    const draft = pull({ draft: true, autoMerge: false, mergeStateStatus: status, checks: passed });
    expect(await watch(pull(), github(draft))).toMatchObject({ kind: "draft" });
  },
);

test("a draft is watched while its checks run, and a failed one wakes the agent", async () => {
  const draft = { draft: true, autoMerge: false, mergeStateStatus: "BEHIND" };
  const it = github(
    pull({ ...draft, checks: running }),
    pull({ ...draft, checks: running }),
    pull({ ...draft, checks: failed }),
  );
  const outcome = await watch(pull(), it);
  expect(outcome).toMatchObject({ kind: "needs", what: "failed" });
  const words = outcome.kind === "needs" ? outcome.words : "";
  expect(words).toContain("a draft");
  expect(words).not.toContain("pnpm pr");
});

// Checks take a moment to appear after a push, so none isn't all of them finished.
test("a draft with no checks is watched until the time limit, then left quietly", async () => {
  const it = github(pull({ draft: true, autoMerge: false, mergeStateStatus: "CLEAN" }));
  expect(await watch(pull(), it)).toMatchObject({ kind: "draft" });
  expect(it.now()).toBe(25 * 60_000);
});

test("a watch stops after 25 minutes of waiting", async () => {
  const it = github(pull());
  expect(await watch(pull(), it)).toMatchObject({ kind: "needs", what: "slow" });
  expect(it.now()).toBe(25 * 60_000);
});

// A GitHub whose reads fail where `reads` has no state, and then answer as the last one does.
function flaky(...reads: (Watched | undefined)[]): Github {
  const it = github(pull());
  let at = 0;
  return {
    ...it,
    read: () => {
      const state = reads[Math.min(at++, reads.length - 1)];
      if (!state) throw new Error("GET pulls/7 failed: HTTP 502");
      return state;
    },
  };
}

// A watch asks GitHub a few hundred times, so one failed call is likely and says nothing.
test("a failed call to GitHub is asked again, unless it fails three times in a row", async () => {
  const merged = pull({ state: "MERGED" });
  const twice = [undefined, undefined, pull()];
  expect(await watch(pull(), flaky(...twice, ...twice, merged))).toMatchObject({ kind: "merged" });
  const it = flaky(undefined);
  const outcome = await watch(pull(), it);
  expect(outcome).toMatchObject({ kind: "needs", what: "error" });
  expect(outcome.kind === "needs" && outcome.words).toContain("HTTP 502");
  expect(it.now()).toBe(30_000);
});

test("one process watches a pull request, and a watcher that has gone is replaced", () => {
  const file = join(tmp("craftz-wait-"), "watching");
  expect(claim(file)).toBe(true);
  expect(claim(file)).toBe(false);
  // No process has this id, and an empty file names none.
  for (const gone of ["999999999", ""]) {
    writeFileSync(file, gone);
    expect(claim(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(String(process.pid));
  }
});

test("a problem is told once for each commit", () => {
  const file = join(tmp("craftz-wait-"), "told");
  expect(firstTime(file, "a1 failed")).toBe(true);
  expect(firstTime(file, "a1 failed")).toBe(false);
  expect(firstTime(file, "a1 conflict")).toBe(true);
  expect(firstTime(file, "a2 conflict")).toBe(true);
});
