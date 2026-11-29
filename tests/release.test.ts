/** @prose
 * # The release's test
 *
 * A release starts from a current plan. Its summary names the version, and no step is ticked,
 * since a finished step has left Next. Reading the plan from GitHub is left to running it.
 *
 * A run can fail part of the way, as GitHub's did while turning auto-merge on. The next run takes
 * what it left, so each such state is passed in. What the pushed branch holds is asked of git.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import type { Pull } from "../src/github.ts";
import { onOrigin, openRelease, type Releasing, unready } from "../src/release.ts";
import { tmp } from "./temp.ts";

const plan = (summary: string, next = "- **A step.** Still to do."): string =>
  `# Plan\n\n${summary}\n\n## Next, in order\n\n${next}\n`;

test("a plan that names the version and ticks nothing is ready", () => {
  expect(unready(plan("craftz 0.9.0 is on npm."), "0.9.0")).toBeUndefined();
});

test("a plan that names another version isn't", () => {
  expect(unready(plan("craftz 0.8.0 is on npm."), "0.9.0")).toBe("its summary doesn't name 0.9.0");
  expect(unready(plan("craftz is on npm.", "- 0.9.0 comes next."), "0.9.0")).toBe(
    "its summary doesn't name 0.9.0",
  );
});

test("a ticked step isn't ready", () => {
  expect(unready(plan("0.9.0 is on npm.", "- [x] **Done.** Merged."), "0.9.0")).toBe(
    "it has a ticked step, which belongs in Where it is or the doc that states it",
  );
});

test("the summary is read after the metadata", () => {
  expect(unready(`---\ntitle: Plan\n---\n${plan("0.9.0 is on npm.")}`, "0.9.0")).toBeUndefined();
});

const pull: Pull = {
  number: 7,
  title: "v0.9.0",
  url: "https://example.invalid/7",
  state: "OPEN",
  mergeStateStatus: "UNKNOWN",
  headRefOid: "a1",
  headRefName: "release-0.9.0",
  labels: [],
  autoMerge: false,
  draft: false,
};

// A GitHub that records what it's asked, with the pull request `open` already there.
function github(open?: Pull): Releasing & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    open: () => open,
    create: () => (asked.push("create"), pull),
    label: (number) => void asked.push(`label ${number}`),
    autoMerge: (number) => void asked.push(`auto-merge ${number}`),
  };
}

test("a release opens its pull request and turns on auto-merge", () => {
  const it = github();
  expect(openRelease(it)).toEqual({ pull, found: false });
  expect(it.asked).toEqual(["create", "auto-merge 7"]);
});

test("a release run again takes the open pull request, and finishes it", () => {
  const it = github(pull);
  expect(openRelease(it)).toEqual({ pull, found: true });
  expect(it.asked).toEqual(["label 7", "auto-merge 7"]);
});

test("a release that fails says to run it again", () => {
  const it = github();
  it.autoMerge = () => {
    throw new Error("GraphQL: Something went wrong");
  };
  expect(() => openRelease(it)).toThrow(
    /^GraphQL: Something went wrong\nRun the same command again/,
  );
});

test("a release's branch on origin is used again only when it holds the same change", () => {
  const dir = tmp("craftz-release-test-");
  const clone = join(dir, "clone");
  const git = (...args: string[]): string =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=T",
        "-c",
        "user.email=t@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: clone, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
  execFileSync("git", ["init", "--quiet", "--bare", "origin.git"], { cwd: dir });
  execFileSync("git", ["clone", "--quiet", "origin.git", "clone"], { cwd: dir, stdio: "ignore" });
  const commit = (version: string, message: string): string => {
    writeFileSync(join(clone, "package.json"), `{ "version": "${version}" }\n`);
    git("add", "package.json");
    return git("commit-tree", git("write-tree"), "-p", "HEAD", "-m", message);
  };
  writeFileSync(join(clone, "package.json"), "{}\n");
  git("add", "package.json");
  git("commit", "--quiet", "-m", "start");

  const first = commit("0.9.0", "v0.9.0");
  expect(onOrigin(clone, "release-0.9.0", first)).toBe("absent");
  git("push", "--quiet", "origin", `${first}:refs/heads/release-0.9.0`);
  expect(onOrigin(clone, "release-0.9.0", commit("0.9.0", "v0.9.0 again"))).toBe("same");
  expect(onOrigin(clone, "release-0.9.0", commit("0.9.1", "v0.9.1"))).toBe("other");
});
