/** @prose
 * # The pull request commands' test
 *
 * Holds `craftz pr` and `craftz gone` to what they read from git and the notes config, without
 * running git. The fix that moves a repository onto them is tested too, since it deletes files.
 * Writing the outline runs in a new repository, once with prose installed and once without.
 *
 * The tests that delete branches find a `gh` that fails first on their `PATH`. The real one asked
 * GitHub about a repository that doesn't exist, and a test timed out waiting. The one that runs
 * `gone` gives it an empty temporary folder, too. `gone` sizes every folder craftz left in there,
 * and the run's own holds what every other test writes ([temp.ts](temp.ts)).
 */
import { tmp } from "./temp.ts";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import {
  catchUp as catchUpCheckout,
  ending,
  goneIn,
  keptLine,
  heldBy,
  tipsIn,
  keptBecause,
  pullMain,
  restarted,
  unmerged,
  writeOutline,
  type Tip,
} from "../src/gone.ts";
import { joined } from "../src/args.ts";
import {
  branchFrom,
  branchOf,
  catchUp,
  labelProblem,
  labelsIn,
  leftBy,
  nextOf,
  renameBranch,
  startOn,
  timingOf,
  titled,
  movedBy,
  took,
  verifyCaughtUp,
  writeSteps,
} from "../src/pr.ts";
import { type Check, failedCheck, stalledIn } from "../src/github.ts";
import { type Pkg, here } from "../src/reference.ts";
import { LABELS } from "../src/settings.ts";
import { parse, walk } from "@amitkaps/markz";
import { parse as parseYaml } from "yaml";
import { RULES } from "../src/rules.ts";

test("a pull request's labels are the ones the notes group by", () => {
  const notes = readFileSync(join(here, "package", ".github", "notes.yml"), "utf8");
  expect(labelsIn(notes)).toEqual(["internal", "breaking", "added", "fixed", "changed", "docs"]);
});

/** @prose
 * The rules' table of labels says each one's heading and what it's for. The headings are
 * `notes.yml`'s and the meanings `labels.json`'s, so the table is held to both, and none of the
 * three can say something the others don't.
 */
test("the rules' table of labels is the notes' headings and the labels' meanings", () => {
  const notes = parseYaml(readFileSync(join(here, "package", ".github", "notes.yml"), "utf8")) as {
    changelog: { exclude: { labels: string[] }; categories: { title: string; labels: string[] }[] };
  };
  const heading = (name: string): string =>
    notes.changelog.exclude.labels.includes(name)
      ? "left out"
      : (notes.changelog.categories.find((c) => c.labels.includes(name))?.title ?? "");
  const markdown = readFileSync(join(here, "..", "docs", "rules.md"), "utf8");
  const tree = parse(markdown);
  const tables: string[][][] = [];
  walk(tree, {
    enter(node) {
      if (tree.type(node) !== "table") return true;
      const rows = [...tree.children(node)].map((row) =>
        [...tree.children(row)].map((cell) =>
          markdown
            .slice(tree.start(cell), tree.end(cell))
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .trim(),
        ),
      );
      tables.push(rows);
      return false;
    },
  });
  const table = tables.find((rows) => rows[0]?.[0] === "Label");
  expect(table?.slice(1)).toEqual(
    LABELS.map(({ name, description }) => [`\`${name}\``, heading(name), description]),
  );
});

test("a package's pull request takes one of its notes' labels, and any other takes none", () => {
  const known = ["added", "fixed"];
  expect(labelProblem(known, "fixed")).toBeUndefined();
  expect(labelProblem([], undefined)).toBeUndefined();
  expect(labelProblem(known, undefined)).toBe("Label this pull request with one of added, fixed.");
  expect(labelProblem(known, "docs")).toBe("docs isn't one of added, fixed.");
  expect(labelProblem([], "fixed")).toBe("Only a package takes a label.");
});

test("a branch is named after the title, at most 48 characters", () => {
  expect(branchOf("Docs point at craftz, not ship!")).toBe("docs-point-at-craftz-not-ship");
  expect(branchOf("a ".repeat(30))).toBe("a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a-a");
});

test("a branch named after the title keeps the folder of the branch it starts from", () => {
  expect(branchFrom("main", "Fix the thing")).toBe("fix-the-thing");
  expect(branchFrom("claude/old-work", "Fix the thing")).toBe("claude/fix-the-thing");
  expect(branchFrom("team/agent/old", "Fix the thing")).toBe("team/agent/fix-the-thing");
});

test("a branch whose upstream is gone says which, and that alone doesn't make it merged", () => {
  const refs = "gone\t[gone]\t/repo moved\ta1\tclaude/gone\nahead\t[ahead 1]\t\tb1\tahead";
  expect(tipsIn(refs)).toEqual([
    { branch: "gone", worktree: "/repo moved", commit: "a1", goneFrom: "claude/gone" },
    { branch: "ahead", worktree: "", commit: "b1" },
  ]);
  expect(goneIn(tipsIn(refs), () => false)).toEqual([]);
});

test("a branch whose last commit merged is deleted, with or without an upstream", () => {
  const refs = [
    "main\t\t/repo\tm1",
    "kept\t\t\ta1",
    "checkout\t\t\tb1",
    "squashed\t[ahead 3]\t\tc1",
    "after\t[ahead 1]\t\tc2",
    "old\t\t/repo moved\tb1",
  ].join("\n");
  const merged = ({ commit }: Tip) => ["m1", "b1", "c1"].includes(commit);
  expect(goneIn(tipsIn(refs), merged)).toEqual([
    { branch: "checkout" },
    { branch: "squashed" },
    { branch: "old", worktree: "/repo moved" },
  ]);
});

test("the outline is written only where prose is installed", () => {
  const dir = tmp("craftz-outline-");
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x" }));
  writeOutline(dir);
  expect(existsSync(join(dir, "outline.md"))).toBe(false);
  const bin = join(dir, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "prose"), '#!/bin/sh\necho "# Outline" > outline.md\n');
  chmodSync(join(bin, "prose"), 0o755);
  writeOutline(dir);
  expect(readFileSync(join(dir, "outline.md"), "utf8")).toBe("# Outline\n");
});

test("the fix runs the commands and deletes the copied scripts", () => {
  const dir = tmp("craftz-pr-");
  const scripts = { pr: "node scripts/pr.ts", gone: "node scripts/gone.ts" };
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", scripts }));
  mkdirSync(join(dir, "scripts"));
  for (const file of ["pr.ts", "gone.ts"]) writeFileSync(join(dir, "scripts", file), "");
  writeFileSync(join(dir, "scripts", "README.md"), "# Scripts\n\n[pr.ts](pr.ts)\n");
  for (const r of RULES)
    if (r.id.match(/^scripts-(pr|gone)$/) && r.fix?.in === "files") r.fix.apply(dir, here);
  expect(existsSync(join(dir, "scripts"))).toBe(false);
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  expect(pkg.scripts).toEqual({ pr: "craftz pr", gone: "craftz gone" });
});

test("a scripts folder with the repository's own scripts stays", () => {
  const dir = tmp("craftz-pr-");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x" }));
  mkdirSync(join(dir, "scripts"));
  for (const file of ["pr.ts", "own.ts"]) writeFileSync(join(dir, "scripts", file), "");
  for (const r of RULES) if (r.id === "scripts-pr" && r.fix?.in === "files") r.fix.apply(dir, here);
  expect(existsSync(join(dir, "scripts", "pr.ts"))).toBe(false);
  expect(existsSync(join(dir, "scripts", "own.ts"))).toBe(true);
});

test("a branch's pull request decides where a change goes", () => {
  const pr = (state: string, title = "Plan") => ({ number: 55, title, state });
  expect(startOn("main", "Fix")).toEqual({ from: "main" });
  expect(startOn("by-hand", "Fix")).toEqual({ from: "here" });
  expect(startOn("plan", "Plan", pr("OPEN"))).toEqual({ from: "here" });
  expect(startOn("plan", "Fix", pr("OPEN"))).toEqual({ from: "merge" });
  expect(startOn("plan", "Fix", pr("MERGED"))).toEqual({ from: "origin" });
  expect(startOn("plan", "Fix", pr("CLOSED"))).toHaveProperty("stop");
});

const TEXT = ["label", "body", "title"];

test("a body or label is read as given, even one that opens with a dash", () => {
  expect(joined(["t", "--body", "- a list", "--label", "fixed", "--wait"], TEXT)).toEqual([
    "t",
    "--body=- a list",
    "--label=fixed",
    "--wait",
  ]);
  expect(joined(["t", "--body=-x", "--body"], TEXT)).toEqual(["t", "--body=-x", "--body"]);
});

test("--title is read as given, and what follows -- is left alone", () => {
  expect(joined(["--title", "-fix it", "--wait"], TEXT)).toEqual(["--title=-fix it", "--wait"]);
  expect(joined(["--label", "fixed", "--", "--label", "x"], TEXT)).toEqual([
    "--label=fixed",
    "--",
    "--label",
    "x",
  ]);
});

test("a title with no letters or digits can't name a branch", () => {
  expect(branchOf("!!!")).toBe("");
  expect(branchOf("-fix it")).toBe("fix-it");
});

test("a merge says what CI took, the runs a fall behind added, and the wait after it passed", () => {
  expect([took(41_400), took(60_000), took(662_000), took(59_100_000)]).toEqual([
    "41s",
    "1m 0s",
    "11m 2s",
    "16h 25m",
  ]);
  const check = (name: string, startedAt: string, completedAt: string, conclusion = "SUCCESS") => ({
    name,
    conclusion,
    startedAt: `2026-10-24T12:${startedAt}Z`,
    completedAt: `2026-10-24T12:${completedAt}Z`,
  });
  const pr = {
    state: "MERGED",
    draft: false,
    mergeStateStatus: "UNKNOWN",
    mergedAt: "2026-10-24T12:13:00Z",
    statusCheckRollup: [
      check("ci", "00:00", "00:02", "CANCELLED"),
      check("ci", "00:05", "00:50"),
      check("label", "00:05", "01:00"),
    ],
  };
  expect(timingOf(pr)).toBe("CI took 45s, merged 12m 0s after it passed");
  expect(timingOf(pr, 1)).toBe("CI took 45s, ran 2 times, merged 12m 0s after it passed");
  expect(timingOf({ ...pr, mergedAt: undefined, statusCheckRollup: [] })).toBe("");
  // Outside a package, `ci` is a status `pr` posts, which takes no time, and a check the ruleset
  // doesn't require may finish after the merge.
  const posted = {
    ...pr,
    mergedAt: "2026-10-24T12:00:52Z",
    statusCheckRollup: [check("ci", "00:45", "00:45"), check("label", "00:46", "00:53")],
  };
  expect(timingOf(posted)).toBe("merged 7s after it passed");
});

const ran = (conclusion: string, startedAt = "2026-11-29T10:00:00Z") => ({
  name: "ci",
  conclusion,
  startedAt,
});

test("the wait stops on a conflict or a failed check, and acts on a pull request that can move", () => {
  const next = (mergeStateStatus: string, checks = [ran("SUCCESS")], state = "OPEN") =>
    nextOf({ state, mergeStateStatus, statusCheckRollup: checks, draft: false });
  expect(next("DIRTY")).toBe("conflict");
  expect(next("BEHIND", [ran("FAILURE")])).toBe("update");
  expect(next("CLEAN")).toBe("merge");
  expect(next("BLOCKED", [ran("FAILURE")])).toEqual({ failed: "ci" });
  expect(next("BLOCKED", [ran("CANCELLED"), ran("SUCCESS", "2026-11-29T10:01:00Z")])).toBe("ask");
  expect(next("UNKNOWN", [], "MERGED")).toBe("merged");
  expect(next("DIRTY", [], "CLOSED")).toBe("closed");
});

// GitHub reports a draft whose checks passed as clean, and refuses to merge it, so a wait that
// tried never ended.
test("the wait stops at a draft, since nothing merges one", () => {
  const next = (mergeStateStatus: string, checks = [ran("SUCCESS")], state = "OPEN") =>
    nextOf({ state, mergeStateStatus, statusCheckRollup: checks, draft: true });
  for (const status of ["CLEAN", "BEHIND", "BLOCKED", "UNKNOWN"])
    expect(next(status)).toBe("draft");
  expect(next("DIRTY")).toBe("conflict");
  expect(next("BEHIND", [ran("FAILURE")])).toEqual({ failed: "ci" });
  expect(next("UNKNOWN", [], "MERGED")).toBe("merged");
});

test("gone says why the branch's pull request can't merge, and what to run", () => {
  const said = (
    mergeStateStatus: string,
    checks: Check[] = [ran("SUCCESS")],
    labels: string[] = [],
    draft = false,
  ) =>
    unmerged(
      {
        number: 7,
        title: "Keep Ann's branch",
        headRefName: "keep",
        mergeStateStatus,
        labels,
        draft,
      },
      checks,
    );
  const run = "`pnpm pr --title 'Keep Ann'\\''s branch'`";
  // The next change may be in the tree, uncommitted, and `pr` commits all of it.
  const aside =
    "If you've started the next change, first set it aside with `git stash --include-untracked`, and bring it back with `git stash pop` after.";
  expect(said("DIRTY")).toBe(
    `#7 conflicts with main, so it gets no ci run. ${aside} Run ${run}, resolve the conflict it stops at, commit, and run it again.`,
  );
  expect(said("BEHIND", [ran("FAILURE")])).toBe(
    `ci failed on #7. ${aside} Fix it, then run ${run}.`,
  );
  expect(said("BEHIND")).toBe(`#7 is behind main, so it can't merge. ${aside} Run ${run}.`);
  expect(said("BLOCKED", [])).toBe(
    "#7 hasn't merged yet. `pnpm pr` with the next title waits for it.",
  );
  // A package's `pr` stops without a label, so the command carries the pull request's own.
  expect(said("BEHIND", [], ["stale", "fixed"])).toContain("branch' --label fixed`");
  // `pr` turns auto-merge on, which a draft is held back from, so a draft is never told to run it.
  expect(said("CLEAN", [ran("SUCCESS")], [], true)).toBe(
    "#7 is a draft, so nothing merges it. If it should merge, mark it ready for review, as `gh pr ready 7` does. Someone may be holding it.",
  );
  expect(said("DIRTY", [], [], true)).toBe(
    `#7 is a draft, and it conflicts with main. ${aside} Merge main in, resolve the conflict, and push to keep.`,
  );
  expect(said("BEHIND", [ran("FAILURE")], [], true)).toBe(
    `#7 is a draft, and ci failed on it. ${aside} Fix it and push to keep.`,
  );
  // A workflow that never started has no check run, and the fallback said nothing was wrong.
  expect(said("BLOCKED", stalledIn([run479("startup_failure")]))).toBe(
    "CI couldn't start on #7. GitHub Actions does that during an outage, as https://www.githubstatus.com says. Once it's up, run `pnpm gone`, which starts it again.",
  );
});

const run479 = (conclusion: string | null, name = "CI") => ({
  id: 479,
  name,
  conclusion,
  created_at: "2026-12-07T19:22:10Z",
});

test("a workflow run that couldn't start reads as a failed check, and one that ran doesn't", () => {
  expect(
    stalledIn([run479("startup_failure"), run479("success", "Label"), run479(null, "X")]),
  ).toEqual([
    { name: "CI", conclusion: "STARTUP_FAILURE", startedAt: "2026-12-07T19:22:10Z", run: 479 },
  ]);
  expect(failedCheck(stalledIn([run479("startup_failure")]))?.run).toBe(479);
});

// GitHub refused to rerun a Label run that couldn't start, and `gone` said the checks weren't read.
test("gone starts again what couldn't start, and says to push for what GitHub won't rerun", () => {
  const pr = { number: 7, headRefName: "keep" };
  const [ci, label] = stalledIn([run479("startup_failure"), run479("startup_failure", "Label")]);
  const push =
    "push a new commit to keep, which starts every workflow, as `git commit --allow-empty -m 'Run the checks again' && git push` does.";
  expect(restarted(pr, [ci!, label!], [])).toBe(
    "CI and Label couldn't start on #7, so they run again. If they can't start again, GitHub Actions may be down, as https://www.githubstatus.com says, and `pnpm gone` starts them once more.",
  );
  expect(restarted(pr, [ci!, label!], [label!])).toBe(
    `CI couldn't start on #7, so it runs again. If it can't start again, GitHub Actions may be down, as https://www.githubstatus.com says, and \`pnpm gone\` starts it once more. GitHub won't run Label on #7 again, so ${push}`,
  );
  expect(restarted(pr, [label!], [label!])).toBe(`GitHub won't run Label on #7 again, so ${push}`);
});

// Agents read the last few lines of a command. `pr`'s were `verify`'s, so a failure showed no cause
// and the next command ran the checks again to find it.
function quiet(code: number, live = false) {
  const base = tmp("craftz-own-");
  const noisy = `console.log("a test's noise"); console.error("the cause"); process.exit(${code})`;
  const from = pathToFileURL(join(import.meta.dirname, "..", "src", "quietly.ts")).href;
  const script = `import { quietly } from ${JSON.stringify(from)};
quietly([process.execPath, "-e", ${JSON.stringify(noisy)}], ${live});`;
  const ran = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: base },
  });
  return { ...ran, base, said: ran.stdout + ran.stderr };
}

test("a verify that passes prints none of its output, and leaves no file", () => {
  const { status, said, base } = quiet(0);
  expect(status).toBe(0);
  expect(said).not.toContain("noise");
  expect(said).not.toContain("the cause");
  expect(readdirSync(base)).toEqual([]);
});

test("a verify that fails prints its output, and last says where it's saved", () => {
  const { status, stdout, stderr, base } = quiet(3);
  expect(status).toBe(1);
  expect(stdout).toBe("a test's noise\nthe cause\n");
  const [folder = ""] = readdirSync(base);
  const log = join(base, folder, "output.log");
  expect(readFileSync(log, "utf8")).toBe(stdout);
  // Both of the last two lines name it, so a reader of one or two finds it.
  const last = stderr.trim().split("\n").slice(-2);
  expect(last[0]).toContain(log);
  expect(last[0]).toContain("failed");
  expect(last[1]).toContain(folder);
});

test("in a terminal, verify's output shows as it runs", () => {
  expect(quiet(0, true).said).toContain("a test's noise");
});

test("gone names every branch it kept in one line, with one command that deletes them", () => {
  expect(keptLine([])).toBeUndefined();
  expect(keptLine(["a", "b", "c"])).toBe(
    "Kept a, b and c, since GitHub deleted their branches but no merged pull request holds their last commits. `pnpm craftz help gone` says how to check them, and `git branch -D a b c` deletes them.",
  );
});

test("gone ends with what needs doing, the branch's own pull request last", () => {
  expect(ending("browser failed", "Kept a.", "#7 conflicts.")).toEqual([
    "browser failed",
    "Kept a.",
    "#7 conflicts.",
  ]);
  expect(ending("browser passed")).toEqual(["browser passed"]);
  expect(ending(undefined)).toEqual([]);
});

test("a change goes into the open pull request with its exact title", () => {
  const open = [
    { title: "v0.9.0 notes", headRefName: "notes" },
    { title: "v0.9.0", headRefName: "release-0.9.0" },
  ];
  expect(titled(open, "v0.9.0")).toEqual({ title: "v0.9.0", headRefName: "release-0.9.0" });
  expect(titled(open, "v0.9")).toBeUndefined();
});

test("a checkout is caught up on main or a merged branch, and kept with changes or work of its own", () => {
  const merged = [{ branch: "done" }];
  expect(keptBecause("", "main", merged)).toBeUndefined();
  expect(keptBecause("", "done", merged)).toBeUndefined();
  expect(keptBecause(" M src/a.ts", "main", merged)).toBe("kept, with uncommitted changes");
  expect(keptBecause("", "work", merged)).toBe("kept, on work, which hasn't merged");
});

// A step exits the process, so it runs in one of its own. Before, a failed `verify` ended in Node's
// stack trace, which hid the output that said why.
test("a step that fails stops with one line, not a stack trace", () => {
  const gone = pathToFileURL(join(import.meta.dirname, "../src/gone.ts")).href;
  const script = `import { step } from "${gone}"; step(process.execPath, "-e", "process.exit(3)");`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
  });
  expect(run.status).toBe(1);
  expect(run.stderr.trim().split("\n")).toHaveLength(1);
  expect(run.stderr).toContain("failed, and its output above says why");
});

/** @prose
 * `pr` merges `main` into the branch before `verify`. These run it on real repositories, a bare
 * `origin` and a clone of it, with `main` moved on by a second clone, as another pull request would.
 */
const git = (dir: string, ...args: string[]): string =>
  execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  }).trim();

function branchBehindMain(): { dir: string; elsewhere: string; origin: string } {
  const root = tmp("craftz-catchup-");
  const origin = join(root, "origin.git");
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", origin);
  const clone = (name: string): string => {
    git(root, "clone", "--quiet", origin, name);
    // In the repository's own config, since `catchUp` runs `git merge` with the process's
    // environment, and a CI runner has no identity of its own.
    git(join(root, name), "config", "user.name", "t");
    git(join(root, name), "config", "user.email", "t@example.com");
    return join(root, name);
  };
  const dir = clone("work");
  writeFileSync(join(dir, "a.txt"), "one\n");
  writeFileSync(join(dir, "b.txt"), "one\n");
  git(dir, "add", "--all");
  git(dir, "commit", "--quiet", "--message", "start");
  git(dir, "push", "--quiet", "origin", "HEAD:main");
  git(dir, "switch", "--quiet", "--create", "change");
  return { dir, elsewhere: clone("elsewhere"), origin };
}

const landOnMain = (elsewhere: string, file: string, text: string, push = true): void => {
  writeFileSync(join(elsewhere, file), text);
  git(elsewhere, "add", "--all");
  git(elsewhere, "commit", "--quiet", "--message", `change ${file}`);
  if (push) git(elsewhere, "push", "--quiet", "origin", "HEAD:main");
};

// A branch whose pull request, #1, squash-merged. GitHub keeps a pull request's head at
// `refs/pull/1/head` after the branch is gone.
function branchMerged(): { dir: string; elsewhere: string; origin: string; head: string } {
  const repo = branchBehindMain();
  writeFileSync(join(repo.dir, "a.txt"), "mine\n");
  git(repo.dir, "commit", "--quiet", "--all", "--message", "mine");
  const head = git(repo.dir, "rev-parse", "HEAD");
  git(repo.dir, "push", "--quiet", "origin", "HEAD:refs/pull/1/head");
  landOnMain(repo.elsewhere, "a.txt", "mine\n");
  return { ...repo, head };
}

const commit = (dir: string, file: string): string => {
  writeFileSync(join(dir, file), "more\n");
  git(dir, "add", "--all");
  git(dir, "commit", "--quiet", "--message", `add ${file}`);
  return git(dir, "rev-parse", "HEAD");
};

test("a branch made from main under a merged pull request's name is a new one", () => {
  const { dir, head } = branchMerged();
  git(dir, "fetch", "--quiet", "origin");
  git(dir, "switch", "--quiet", "--force-create", "change", "origin/main");
  expect(leftBy(1, head, dir)).toBe("reused");
  commit(dir, "c.txt");
  expect(leftBy(1, head, dir)).toBe("reused");
});

test("a merged branch has only the commits of its own made after the merge", () => {
  const { dir, head } = branchMerged();
  expect(leftBy(1, head, dir)).toBe("nothing");
  // Merging main in afterwards brings its commits, none of them the branch's own.
  git(dir, "fetch", "--quiet", "origin");
  git(dir, "merge", "--quiet", "--no-edit", "origin/main");
  expect(leftBy(1, head, dir)).toBe("nothing");
  const after = commit(dir, "c.txt");
  expect(leftBy(1, head, dir)).toEqual({ after: [after] });
});

test("a merged branch is known by its head on GitHub, which the checkout may lack", () => {
  const { dir, elsewhere } = branchMerged();
  // GitHub's copy gained a commit, as from updating the branch, before it merged.
  git(elsewhere, "fetch", "--quiet", "origin", "refs/pull/1/head");
  git(elsewhere, "switch", "--quiet", "--detach", "FETCH_HEAD");
  const head = commit(elsewhere, "d.txt");
  git(elsewhere, "push", "--quiet", "origin", "HEAD:refs/pull/1/head");
  expect(leftBy(1, head, dir)).toBe("nothing");
});

test("a reused name is left for a new one, with the commits and no upstream", () => {
  const { dir } = branchBehindMain();
  git(dir, "push", "--quiet", "--set-upstream", "origin", "change");
  const mine = commit(dir, "c.txt");
  renameBranch("the-next-change", dir);
  const branches = git(dir, "for-each-ref", "--format=%(refname:short)|%(upstream)", "refs/heads");
  expect(branches.split("\n")).toEqual(["main|refs/remotes/origin/main", "the-next-change|"]);
  expect(git(dir, "rev-parse", "HEAD")).toBe(mine);
  // A branch with no upstream is renamed the same way.
  renameBranch("another", dir);
  expect(git(dir, "branch", "--show-current")).toBe("another");
});

test("ci is posted only on what verify passed: HEAD where it was, and nothing left in the tree", () => {
  const { dir } = branchBehindMain();
  const verified = git(dir, "rev-parse", "HEAD");
  expect(movedBy(verified, dir)).toBeUndefined();
  writeFileSync(join(dir, "a.txt"), "written by verify\n");
  expect(movedBy(verified, dir)).toContain("verify left changes in the tree");
  git(dir, "commit", "--quiet", "--all", "--message", "moved");
  expect(movedBy(verified, dir)).toContain(`HEAD moved from ${verified.slice(0, 7)}`);
});

test("main has moved with no conflict: the branch is merged, not rebased", () => {
  const { dir, elsewhere } = branchBehindMain();
  writeFileSync(join(dir, "a.txt"), "mine\n");
  git(dir, "commit", "--quiet", "--all", "--message", "mine");
  const mine = git(dir, "rev-parse", "HEAD");
  landOnMain(elsewhere, "b.txt", "theirs\n");
  expect(catchUp(dir)).toEqual({ merged: ["origin/main"] });
  expect(readFileSync(join(dir, "b.txt"), "utf8")).toBe("theirs\n");
  expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("mine\n");
  expect(git(dir, "rev-parse", "HEAD^1")).toBe(mine);
  expect(git(dir, "rev-list", "--parents", "-n", "1", "HEAD").split(" ")).toHaveLength(3);
  expect(git(dir, "merge-base", "--is-ancestor", "origin/main", "HEAD")).toBe("");
});

test("main has moved with a conflict: it stops with the files named, merge left in the tree", () => {
  const { dir, elsewhere, origin } = branchBehindMain();
  writeFileSync(join(dir, "a.txt"), "mine\n");
  git(dir, "commit", "--quiet", "--all", "--message", "mine");
  const pushed = git(dir, "ls-remote", origin);
  landOnMain(elsewhere, "a.txt", "theirs\n");
  const after = git(dir, "ls-remote", origin);
  expect(catchUp(dir)).toEqual({ conflicts: ["a.txt"], from: "origin/main" });
  // The merge is left for whoever resolves it, and nothing is pushed.
  expect(git(dir, "rev-parse", "--verify", "MERGE_HEAD")).toMatch(/^[0-9a-f]{40}$/);
  expect(readFileSync(join(dir, "a.txt"), "utf8")).toContain("<<<<<<<");
  expect(git(dir, "ls-remote", origin)).toBe(after);
  expect(after).not.toBe(pushed);
});

test("main hasn't moved: nothing changes", () => {
  const { dir } = branchBehindMain();
  writeFileSync(join(dir, "a.txt"), "mine\n");
  git(dir, "commit", "--quiet", "--all", "--message", "mine");
  const head = git(dir, "rev-parse", "HEAD");
  expect(catchUp(dir)).toEqual({ merged: [] });
  expect(git(dir, "rev-parse", "HEAD")).toBe(head);
  expect(git(dir, "status", "--porcelain")).toBe("");
});

test("a merge to main while verify runs is merged in, and verify runs again", () => {
  const { dir, elsewhere } = branchBehindMain();
  writeFileSync(join(dir, "a.txt"), "mine\n");
  git(dir, "commit", "--quiet", "--all", "--message", "mine");
  const seen: string[] = [];
  const conflict = verifyCaughtUp(() => {
    seen.push(readFileSync(join(dir, "b.txt"), "utf8"));
    if (seen.length === 1) landOnMain(elsewhere, "b.txt", "theirs\n");
  }, dir);
  expect(conflict).toBeUndefined();
  expect(seen).toEqual(["one\n", "theirs\n"]);
  expect(git(dir, "merge-base", "--is-ancestor", "origin/main", "HEAD")).toBe("");
});

test("verify runs once while main holds still, and not at all on a conflict", () => {
  const { dir, elsewhere } = branchBehindMain();
  writeFileSync(join(dir, "a.txt"), "mine\n");
  git(dir, "commit", "--quiet", "--all", "--message", "mine");
  let runs = 0;
  expect(verifyCaughtUp(() => runs++, dir)).toBeUndefined();
  expect(runs).toBe(1);
  landOnMain(elsewhere, "a.txt", "theirs\n");
  expect(verifyCaughtUp(() => runs++, dir)).toMatchObject({ conflicts: ["a.txt"] });
  expect(runs).toBe(1);
});

test("a main that's only behind is fast-forwarded", () => {
  const { dir, elsewhere } = branchBehindMain();
  landOnMain(elsewhere, "b.txt", "theirs\n");
  git(dir, "switch", "--quiet", "main");
  expect(pullMain(dir)).toBeUndefined();
  expect(git(dir, "rev-parse", "HEAD")).toBe(git(elsewhere, "rev-parse", "HEAD"));
  expect(git(dir, "branch", "--list", "main-*")).toBe("");
});

// A plain `git pull` failed here, or merged on `main`, by whatever `pull.rebase` said.
test("a diverged main keeps its commits on a branch, and becomes GitHub's", () => {
  const { dir, elsewhere } = branchBehindMain();
  git(dir, "switch", "--quiet", "main");
  writeFileSync(join(dir, "a.txt"), "stray\n");
  git(dir, "commit", "--quiet", "--all", "--message", "stray");
  const stray = git(dir, "rev-parse", "HEAD");
  landOnMain(elsewhere, "b.txt", "theirs\n");
  writeFileSync(join(dir, "new.txt"), "not committed\n");
  const kept = pullMain(dir);
  expect(kept).toMatch(/^main-kept-[0-9a-f]+$/);
  expect(git(dir, "rev-parse", String(kept))).toBe(stray);
  expect(git(dir, "branch", "--show-current")).toBe("main");
  expect(git(dir, "rev-parse", "HEAD")).toBe(git(elsewhere, "rev-parse", "HEAD"));
  expect(readFileSync(join(dir, "new.txt"), "utf8")).toBe("not committed\n");
});

test("a diverged main with a change the move would overwrite stops, and keeps it", () => {
  const { dir } = branchBehindMain();
  git(dir, "switch", "--quiet", "main");
  writeFileSync(join(dir, "a.txt"), "stray\n");
  git(dir, "commit", "--quiet", "--all", "--message", "stray");
  const stray = git(dir, "rev-parse", "HEAD");
  writeFileSync(join(dir, "a.txt"), "not committed\n");
  // A step that fails exits, so it runs in a process of its own.
  const gone = pathToFileURL(join(import.meta.dirname, "../src/gone.ts")).href;
  const script = `import { pullMain } from "${gone}"; pullMain(${JSON.stringify(dir)});`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
  });
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("failed, and its output above says why");
  expect(git(dir, "rev-parse", "HEAD")).toBe(stray);
  expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("not committed\n");
  // The next run finds the branch it made, and moves on once the change is gone.
  git(dir, "checkout", "--quiet", "--", "a.txt");
  expect(git(dir, "rev-parse", String(pullMain(dir)))).toBe(stray);
});

// A pull request's branch, pushed, with a commit GitHub has and the checkout lacks, as the "Update
// branch" button leaves.
function branchAheadOnGitHub(file: string): { dir: string; elsewhere: string } {
  const { dir, elsewhere } = branchBehindMain();
  writeFileSync(join(dir, "a.txt"), "mine\n");
  git(dir, "commit", "--quiet", "--all", "--message", "mine");
  git(dir, "push", "--quiet", "origin", "change");
  git(elsewhere, "fetch", "--quiet", "origin", "change");
  git(elsewhere, "switch", "--quiet", "--create", "change", "origin/change");
  writeFileSync(join(elsewhere, file), "theirs\n");
  git(elsewhere, "add", "--all");
  git(elsewhere, "commit", "--quiet", "--message", "added on GitHub");
  git(elsewhere, "push", "--quiet", "origin", "change");
  return { dir, elsewhere };
}

test("commits GitHub's copy of the branch has are merged in, so the push goes through", () => {
  const { dir } = branchAheadOnGitHub("c.txt");
  writeFileSync(join(dir, "b.txt"), "mine too\n");
  git(dir, "commit", "--quiet", "--all", "--message", "a fix");
  expect(catchUp(dir, "change")).toEqual({ merged: ["origin/change"] });
  expect(readFileSync(join(dir, "c.txt"), "utf8")).toBe("theirs\n");
  expect(() => git(dir, "push", "--quiet", "origin", "change")).not.toThrow();
});

test("a conflict with GitHub's copy of the branch names it", () => {
  const { dir } = branchAheadOnGitHub("b.txt");
  writeFileSync(join(dir, "b.txt"), "mine too\n");
  git(dir, "commit", "--quiet", "--all", "--message", "a fix");
  expect(catchUp(dir, "change")).toEqual({ conflicts: ["b.txt"], from: "origin/change" });
});

test("a branch GitHub has no copy of catches up on main alone", () => {
  const { dir, elsewhere } = branchBehindMain();
  landOnMain(elsewhere, "b.txt", "theirs\n");
  expect(catchUp(dir, "change")).toEqual({ merged: ["origin/main"] });
});

// Puts a `gh` that fails ahead of any other, until the test ends.
function noGitHub(): void {
  const bin = tmp("craftz-gh-");
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "gh"), 0o755);
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  onTestFinished(() => void vi.unstubAllEnvs());
}

// A new branch has nothing `main` lacks, so it looked merged, and an agent's worktree was removed
// before it had written anything.
test("a new branch in another worktree is kept, and one checked out nowhere is deleted", () => {
  noGitHub();
  const { dir } = branchBehindMain();
  git(dir, "switch", "--quiet", "main");
  const other = join(dir, "..", "other");
  git(dir, "worktree", "add", "--quiet", "-b", "fresh", other, "origin/main");
  expect(catchUpCheckout(dir)).toBe("on main, pulled, 1 merged branch deleted");
  expect(existsSync(join(other, "a.txt"))).toBe(true);
  const branches = git(dir, "for-each-ref", "--format=%(refname:short)", "refs/heads");
  expect(branches.split("\n")).toEqual(["fresh", "main"]);
});

// GitHub deletes a branch once its pull request merges, and that alone once counted as merged, so
// `gone` deleted commits made since.
test("gone keeps a branch with commits of its own after GitHub deleted it", () => {
  noGitHub();
  const { dir } = branchBehindMain();
  git(dir, "push", "--quiet", "--set-upstream", "origin", "change");
  git(dir, "push", "--quiet", "origin", "--delete", "change");
  commit(dir, "c.txt");
  const kept = git(dir, "rev-parse", "HEAD");
  const cli = join(import.meta.dirname, "..", "src", "cli.ts");
  vi.stubEnv("TMPDIR", tmp("craftz-own-"));
  const said = execFileSync(process.execPath, [cli, "gone"], { cwd: dir, encoding: "utf8" });
  expect(git(dir, "rev-parse", "change")).toBe(kept);
  // One line names them all, with one command, since a paragraph each filled the screen every run.
  expect(said.split("\n").filter((line) => line.includes("change"))).toEqual([
    "Kept change, since GitHub deleted its branch but no merged pull request holds its last commit. `pnpm craftz help gone` says how to check it, and `git branch -D change` deletes it.",
  ]);
  // Node loads the whole CLI first, which took over 5 seconds on a busy laptop, as for the others.
}, 30_000);

test("a merged pull request holds its branch's commits, and none made since", () => {
  const { dir, head } = branchMerged();
  const merged = [{ number: 1, ref: "change", head }];
  const tip = (commit: string, goneFrom?: string): Tip => ({
    branch: "change",
    worktree: "",
    commit,
    ...(goneFrom && { goneFrom }),
  });
  expect(heldBy(merged, tip(head), dir)).toBe(true);
  // GitHub's "Update branch" puts a commit on the pull request that the checkout never had.
  commit(dir, "c.txt");
  const later = git(dir, "rev-parse", "HEAD");
  git(dir, "push", "--quiet", "--force", "origin", "HEAD:refs/pull/1/head");
  git(dir, "reset", "--quiet", "--hard", head);
  const updated = [{ number: 1, ref: "change", head: later }];
  expect(heldBy(updated, tip(head, "change"), dir)).toBe(true);
  expect(heldBy(updated, tip(head, "another"), dir)).toBe(false);
  expect(heldBy(updated, tip(head), dir)).toBe(false);
  expect(heldBy(merged, tip(later, "change"), dir)).toBe(false);
  // A branch started over on `main` is `main`'s to decide, so a new one in a worktree stays.
  const start = git(dir, "rev-parse", "origin/main");
  expect(heldBy(updated, tip(start, "change"), dir)).toBe(false);
});

/** A `gh` that knows of no pull request until `pr` opens one, titled "A change". It writes what `pr` sends to open
 *  it, or to edit it, to the file it returns. */
function fakeGitHub(): string {
  const bin = tmp("craftz-gh-");
  const sent = join(bin, "sent.json");
  const made = JSON.stringify({
    number: 1,
    title: "A change",
    state: "open",
    merged_at: null,
    html_url: "https://github.com/o/r/pull/1",
    head: { sha: "a", ref: "b" },
  });
  writeFileSync(
    join(bin, "gh"),
    [
      "#!/bin/sh",
      'case "$*" in',
      `  *--paginate*) if test -f ${sent}; then echo '${made}'; fi ;;`,
      '  *"--method GET"*) echo "[]" ;;',
      `  *"--method POST "*/pulls" --input -") cat > ${sent}; echo '${made}' ;;`,
      // It reads what it's sent, as `gh` does. One that exited first left the write failing.
      '  *"--method PUT"*) cat > /dev/null; echo "{}" ;;',
      `  *"--method PATCH "*/pulls/1" --input -") cat > ${sent}; echo '${made}' ;;`,
      "  *) exit 1 ;;",
      "esac",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "gh"), 0o755);
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  vi.stubEnv("TMPDIR", tmp("craftz-own-"));
  onTestFinished(() => void vi.unstubAllEnvs());
  return sent;
}

// A run that stops at `verify` is run again with only its title, and a pull request opened then
// had no description.
test("a body given to a run that verify stopped opens the pull request a later run makes", () => {
  const sent = fakeGitHub();
  const { dir } = branchBehindMain();
  git(dir, "switch", "--quiet", "main");
  const scripts = { verify: 'test "$VERIFY" = pass' };
  // A package, whose pull request stays open for CI on GitHub.
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", scripts }));
  const cli = join(import.meta.dirname, "..", "src", "cli.ts");
  const pr = (...args: string[]) =>
    spawnSync(process.execPath, [cli, "pr", ...args], { cwd: dir, encoding: "utf8" });
  expect(pr("A change", "--body", "Why it changed.").status).toBe(1);
  expect(existsSync(sent)).toBe(false);
  vi.stubEnv("VERIFY", "pass");
  const again = pr("A change");
  expect(again.stderr).toBe("");
  expect(JSON.parse(readFileSync(sent, "utf8"))).toMatchObject({ body: "Why it changed." });
  // Once it's open, a body given replaces its description.
  expect(pr("A change", "--body", "Why, better.").stderr).toBe("");
  expect(JSON.parse(readFileSync(sent, "utf8"))).toEqual({ body: "Why, better." });
}, 30_000);

// What `main` does while a pull request waits: holds, moves, or holds while GitHub first reads the
// pull request as behind, as it does for a moment after a push.
type Main = "held" | "moved" | "stale";

// A `gh` for a repository that isn't a package. It reads its pull request as merged once each `ci`
// it needs is posted. Its first reading is behind, unless `main` held, and where `main` moved it
// pushes the commit `elsewhere` has first.
function fakeLaptopGitHub(elsewhere: string, main: Main): string {
  const bin = tmp("craftz-gh-");
  const posted = join(bin, "posted");
  const opened = join(bin, "opened");
  const pull = (state: string, merged: string | null, mergeable: string) =>
    JSON.stringify({
      number: 1,
      title: "A change",
      state,
      merged_at: merged,
      mergeable_state: mergeable,
      html_url: "https://github.com/o/r/pull/1",
      head: { sha: "a", ref: "b" },
    });
  const open = pull("open", null, "behind");
  const merged = pull("closed", "2026-01-01T00:00:00Z", "unknown");
  const needed = main === "moved" ? 2 : 1;
  const gets = join(bin, "gets");
  const move = main === "moved" ? `git -C ${elsewhere} push --quiet origin HEAD:main; ` : "";
  writeFileSync(
    join(bin, "gh"),
    [
      "#!/bin/sh",
      'case "$*" in',
      `  *--paginate*/pulls*) if test -f ${opened}; then echo '${open}'; fi ;;`,
      "  *--paginate*) ;;",
      `  *"--method POST "*/statuses/*) cat >> ${posted}; echo "$*" | sed 's/.*statuses.//; s/ .*//' >> ${posted}.sha; echo "{}" ;;`,
      `  *"--method POST "*/pulls" --input -") cat > /dev/null; touch ${opened}; echo '${open}' ;;`,
      `  *"--method GET "*/pulls/1) n=$(cat ${gets} 2>/dev/null || echo 0); echo $((n + 1)) > ${gets}; if test "$n" = 0 && test ${main} != held; then ${move}echo '${open}'; elif test "$(wc -l < ${posted}.sha)" -ge ${needed}; then echo '${merged}'; else echo '${open}'; fi ;;`,
      '  *"--method GET"*) echo "[]" ;;',
      '  *"--method PUT"*) cat > /dev/null; echo "{}" ;;',
      "  *) exit 1 ;;",
      "esac",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "gh"), 0o755);
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  vi.stubEnv("TMPDIR", tmp("craftz-own-"));
  onTestFinished(() => void vi.unstubAllEnvs());
  return posted;
}

const hows: Record<Main, string> = {
  held: "main held",
  moved: "main moved, so it merges main in, verifies and posts again",
  stale: "GitHub read it as behind with main where it was, so it asks again",
};
for (const main of ["held", "moved", "stale"] as const) {
  const behind = main === "moved";
  test(`outside a package, pr posts ci on what verify passed, and ends on main: ${hows[main]}`, () => {
    const { dir, elsewhere } = branchBehindMain();
    landOnMain(elsewhere, "b.txt", "theirs\n", false);
    const posted = fakeLaptopGitHub(elsewhere, main);
    git(dir, "switch", "--quiet", "main");
    const scripts = { verify: "echo verified >> ../verified.log" };
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, scripts }));
    const cli = join(import.meta.dirname, "..", "src", "cli.ts");
    const run = spawnSync(process.execPath, [cli, "pr", "A change"], {
      cwd: dir,
      encoding: "utf8",
    });
    expect(run.status, run.stdout + run.stderr).toBe(0);
    expect(git(dir, "branch", "--show-current")).toBe("main");
    const shas = readFileSync(`${posted}.sha`, "utf8").trim().split("\n");
    expect(shas).toHaveLength(behind ? 2 : 1);
    // Each status is on a commit the branch had when it was pushed, the last on its head.
    const head = git(dir, "rev-parse", "origin/a-change");
    expect(shas.at(-1)).toBe(head);
    expect(JSON.parse(readFileSync(posted, "utf8").split("}")[0] + "}")).toMatchObject({
      state: "success",
      context: "ci",
    });
    // Main merged in, as a commit with two parents, and never GitHub's update.
    const parents = git(dir, "rev-list", "--parents", "-n", "1", head).split(" ");
    expect(parents).toHaveLength(behind ? 3 : 2);
    expect(
      readFileSync(join(dir, "..", "verified.log"), "utf8")
        .trim()
        .split("\n"),
    ).toHaveLength(behind ? 2 : 1);
  }, 30_000);
}

test("pr writes the format and the generated files, and leaves the lint fixes to fix", () => {
  expect(writeSteps("vp check --fix")).toEqual([["pnpm", "exec", "vp", "fmt"]]);
  expect(writeSteps("vp check --fix && pnpm run outline && pnpm run rules-index")).toEqual([
    ["pnpm", "exec", "vp", "fmt"],
    ["pnpm", "run", "outline"],
    ["pnpm", "run", "rules-index"],
  ]);
  // A fix that isn't the rule's runs whole, as `scripts-fix` reports it.
  expect(writeSteps("eslint --fix && prettier -w .")).toEqual([["pnpm", "run", "fix"]]);
  expect(writeSteps("vp check --fix && node gen.ts")).toEqual([["pnpm", "run", "fix"]]);
  expect(writeSteps(undefined)).toEqual([]);
});
