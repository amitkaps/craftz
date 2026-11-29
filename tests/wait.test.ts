/** @prose
 * # The watch's test
 *
 * Holds `craftz wait` to its limits, with GitHub and the clock passed in. So each way a watch ends
 * runs in no time, and without a pull request.
 */
import { tmp } from "./temp.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { claim, firstTime, gaveUp, type Github, type Watched, watch } from "../src/wait.ts";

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
  checks: [],
  ...more,
});

// A GitHub that answers with `states` in turn, then the last of them again, and a clock that each
// pause moves on by ten seconds.
function github(...states: Watched[]): Github & { acted: string[] } {
  let time = 0;
  let at = 0;
  const acted: string[] = [];
  return {
    acted,
    read: () => states[Math.min(at++, states.length - 1)] ?? pull(),
    act: (next) => void acted.push(next),
    pause: async () => void (time += 10_000),
    now: () => time,
  };
}

const failed = [{ name: "ci", status: "COMPLETED", conclusion: "FAILURE" }];

test("a watch updates and merges until the pull request has merged", async () => {
  const it = github(
    pull(),
    pull({ mergeStateStatus: "BEHIND" }),
    pull({ mergeStateStatus: "CLEAN" }),
    pull({ state: "MERGED", autoMerge: false }),
  );
  expect(await watch(pull(), it)).toMatchObject({ kind: "merged" });
  expect(it.acted).toEqual(["update", "merge"]);
});

test.each([
  ["conflict", pull({ mergeStateStatus: "DIRTY" }), "conflicts with main"],
  ["failed", pull({ checks: failed }), "ci failed on #7"],
  ["closed", pull({ state: "CLOSED" }), "closed without merging"],
  ["auto-merge-off", pull({ mergeStateStatus: "CLEAN", autoMerge: false }), "auto-merge is off"],
  ["auto-merge-off", pull({ mergeStateStatus: "BEHIND", autoMerge: false }), "auto-merge is off"],
])("a watch stops for the agent on %s, and changes nothing", async (what, state, words) => {
  const it = github(state);
  const outcome = await watch(pull(), it);
  expect(outcome).toMatchObject({ kind: "needs", what });
  expect(outcome.kind === "needs" && outcome.words).toContain(words);
  expect(outcome.kind === "needs" && outcome.words).toContain("the-change");
  expect(it.acted).toEqual([]);
});

test("a watch updates a branch three times, then stops", async () => {
  const it = github(pull({ mergeStateStatus: "BEHIND" }));
  expect(await watch(pull(), it)).toMatchObject({ kind: "needs", what: "behind" });
  expect(it.acted).toEqual(["update", "update", "update"]);
});

test("a watch stops after 25 minutes of waiting", async () => {
  const it = github(pull());
  expect(await watch(pull(), it)).toMatchObject({ kind: "needs", what: "slow" });
  expect(it.now()).toBe(25 * 60_000);
});

test("a call to GitHub that fails ends the watch with its message", async () => {
  const it = github(pull());
  const outcome = await watch(pull(), {
    ...it,
    read: () => {
      throw new Error("GET pulls/7 failed: HTTP 502");
    },
  });
  expect(outcome).toMatchObject({ kind: "needs", what: "error" });
  expect(outcome.kind === "needs" && outcome.words).toContain("HTTP 502");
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

test("a commit given up on as behind isn't updated again", () => {
  const file = join(tmp("craftz-wait-"), "told");
  expect(gaveUp(file, "a1")).toBe(false);
  firstTime(file, "a1 failed");
  expect(gaveUp(file, "a1")).toBe(false);
  firstTime(file, "a1 behind");
  expect(gaveUp(file, "a1")).toBe(true);
  expect(gaveUp(file, "a2")).toBe(false);
});
