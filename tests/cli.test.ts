/** @prose
 * # The command's test
 *
 * Runs `craftz check` and `craftz fix` as a repository runs them, from the package
 * [packed.ts](packed.ts) packed, installed in a package that `pnpm new` writes, after taking its
 * `prepack` script out. check has to name the rule and fail, and fix has to put it
 * back, so the command and `pnpm align` can't disagree on what a fix does.
 *
 * fix has to name the one file it changed, and a second run has to change nothing.
 *
 * A hold in `craftz.config.ts` makes a holdable rule's error a warning, and the check passes. A hold
 * on a rule that isn't holdable, or one with nothing to hold, fails it.
 *
 * `craftz new` runs from the package too, so the files it writes from have to be in it, and
 * `craftz help` reads usage from it.
 */
import { tmp } from "./temp.ts";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { here } from "../src/reference.ts";
import { join } from "node:path";
import { beforeAll, expect, inject, test } from "vite-plus/test";
import { departuresAt, departuresText } from "../src/departures.ts";
import { write } from "../src/starter.ts";
import { commands } from "../src/stated.ts";
import { type Command, type Script, SCRIPTS, reading } from "../src/args.ts";
import { usePacked } from "./packed.ts";

const dir = join(tmp("craftz-cli-"), "example");
// The Markdown a pipe or an agent reads, even under a runner that forces colour.
const { FORCE_COLOR: _, ...rest } = process.env;
const env = { ...rest, NO_COLOR: "1" };
// Writes `hold` into the repository's `craftz.config.ts`, beside the record `new` wrote.
const holding = (hold: Record<string, string>) => {
  const { codeHealth } = departuresAt(dir) as { codeHealth?: unknown };
  writeFileSync(join(dir, "craftz.config.ts"), departuresText({ hold, codeHealth }));
};

const craftz = (...args: string[]) =>
  spawnSync(join(dir, "node_modules/.bin/craftz"), args, { cwd: dir, encoding: "utf8", env });

beforeAll(async () => {
  await write(dir, {
    name: "example",
    description: "An example, from craftz's test.",
    start: { package: true, site: false, private: false, internal: false },
  });
  const restore = usePacked(dir, inject("tarball"));
  execFileSync("pnpm", ["install"], { cwd: dir, stdio: "pipe" });
  restore();
}, 120_000);

test("check finds what fix puts back", () => {
  const file = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(file, "utf8")) as { scripts: Record<string, string> };
  delete pkg.scripts["prepack"];
  writeFileSync(file, JSON.stringify(pkg, null, 2));

  const checked = craftz("check", dir);
  expect(checked.status).toBe(1);
  expect(checked.stdout).toContain("    craftz: warning: releases-packing: prepack is undefined");
  expect(checked.stdout).toContain("craftz: `craftz rules <id>` prints the rule an id names");

  const fixed = craftz("fix", dir);
  expect([fixed.status, fixed.stdout]).toEqual([0, expect.stringContaining(`✓ ${dir}`)]);
  expect(fixed.stdout).toMatch(/^Changed:\n {4}package\.json\n/);

  const again = craftz("fix", dir);
  expect([again.status, again.stdout]).toEqual([0, expect.stringMatching(/^Changed nothing\./)]);
}, 30_000);

test("a repository's browser workflow is compared with the reference's", () => {
  const file = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(file, "utf8")) as { scripts: Record<string, string> };
  pkg.scripts["test:browser"] = "playwright test";
  writeFileSync(file, JSON.stringify(pkg, null, 2));
  const workflow = join(dir, ".github/workflows/browser.yml");
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });

  // Without the workflow the repository is told it has none.
  expect(craftz("check", dir).stdout).toContain("github-browser: no .github/workflows/browser.yml");

  // With the reference's, it isn't told anything, so the survey reads the file it has.
  copyFileSync(join(here, ".github/workflows/browser.yml"), workflow);
  expect(craftz("check", dir).stdout).not.toContain("github-browser");

  // The trigger is the repository's own, so a narrower one with `workflow_dispatch` kept is fine.
  const reference = readFileSync(workflow, "utf8");
  writeFileSync(
    workflow,
    reference.replace("branches: [main]", "branches: [main]\n    paths-ignore: ['**/*.md']"),
  );
  expect(craftz("check", dir).stdout).not.toContain("github-browser");

  // Without `workflow_dispatch` there is no run by hand, and a changed step isn't the trigger.
  writeFileSync(workflow, reference.replace("  workflow_dispatch:\n", ""));
  expect(craftz("check", dir).stdout).toContain(
    "github-browser: .github/workflows/browser.yml differs",
  );
  writeFileSync(workflow, reference.replace("timeout-minutes: 8", "timeout-minutes: 9"));
  expect(craftz("check", dir).stdout).toContain(
    "github-browser: .github/workflows/browser.yml differs",
  );

  // The later tests use the same folder, so it goes back as it was.
  rmSync(workflow);
  delete pkg.scripts["test:browser"];
  writeFileSync(file, JSON.stringify(pkg, null, 2));
}, 30_000);

test("a rule prints with its address", () => {
  const { status, stdout } = craftz("rules", "releases-packing");
  expect([status, stdout]).toEqual([
    0,
    expect.stringMatching(
      /^- `releases-packing`: [^\n]+\n {2}https:\/\/craftz\.amitkaps\.com\/docs\/rules\.md#releases-packing\n$/,
    ),
  ]);
});

test("new runs from the package, with the files it writes", () => {
  const craftzDir = join(dir, "node_modules/@amitkaps/craftz");
  expect(["reference/gitignore", "LICENSE"].filter((f) => !existsSync(join(craftzDir, f)))).toEqual(
    [],
  );
  const { status, stderr } = craftz("new");
  expect([status, stderr]).toEqual([1, expect.stringMatching(/^Usage: craftz new /)]);
});

test("a hold lets a holdable rule's warning pass, with its reason", () => {
  const file = join(dir, "package.json");
  const departures = join(dir, "craftz.config.ts");
  const [original, before] = [readFileSync(file, "utf8"), readFileSync(departures, "utf8")];
  const pkg = JSON.parse(original) as { devDependencies: Record<string, string> };
  try {
    pkg.devDependencies["@types/node"] = "25.9.3";
    writeFileSync(file, JSON.stringify(pkg, null, 2));
    holding({ "tools-types-node": "A tool needs 25. Move when it takes 26." });
    const held = craftz("check", dir);
    expect([held.status, held.stdout]).toEqual([
      0,
      expect.stringContaining("craftz: warning: tools-types-node: "),
    ]);
    expect(held.stdout).toContain("; held: A tool needs 25.");

    holding({ "scripts-verify": "A choice." });
    const choice = craftz("check", dir);
    expect([choice.status, choice.stdout]).toEqual([
      1,
      expect.stringContaining("scripts-verify: is held, but it isn't"),
    ]);

    writeFileSync(file, original);
    holding({ "tools-types-node": "Nothing left to hold." });
    const stale = craftz("check", dir);
    expect([stale.status, stale.stdout]).toEqual([1, expect.stringContaining("drop the hold")]);
  } finally {
    writeFileSync(file, original);
    writeFileSync(departures, before);
  }
  // Three checks in a row, beside new's verify runs, can pass five seconds.
}, 30_000);

test("a hold under a rule's old id still holds, and fix renames it", () => {
  const file = join(dir, "package.json");
  const departures = join(dir, "craftz.config.ts");
  const [original, before] = [readFileSync(file, "utf8"), readFileSync(departures, "utf8")];
  const pkg = JSON.parse(original) as { devDependencies: Record<string, string> };
  try {
    pkg.devDependencies["@types/node"] = "25.9.3";
    writeFileSync(file, JSON.stringify(pkg, null, 2));
    holding({ "versions-types-node": "A tool needs 25." });
    const old = craftz("check", dir);
    expect([old.status, old.stdout]).toEqual([
      1,
      expect.stringContaining("versions-types-node is held under its old id"),
    ]);
    expect(old.stdout).toContain("; held: A tool needs 25.");

    expect(craftz("fix", dir).status).toBe(0);
    const fixed = JSON.parse(readFileSync(file, "utf8")) as typeof pkg;
    expect([
      (departuresAt(dir) as { hold?: unknown }).hold,
      fixed.devDependencies["@types/node"],
    ]).toEqual([{ "tools-types-node": "A tool needs 25." }, "25.9.3"]);
  } finally {
    writeFileSync(file, original);
    writeFileSync(departures, before);
  }
}, 30_000);

test("a hold in package.json, where it once was, moves to craftz.config.ts", () => {
  const file = join(dir, "package.json");
  const departures = join(dir, "craftz.config.ts");
  const [original, before] = [readFileSync(file, "utf8"), readFileSync(departures, "utf8")];
  const pkg = JSON.parse(original) as { craftz?: { hold: Record<string, string> } };
  try {
    pkg.craftz = { hold: { "tools-tsconfig": "A tool writes its own." } };
    writeFileSync(file, JSON.stringify(pkg, null, 2));
    expect(craftz("check", dir).stdout).toContain(
      "tools-craftz-config: package.json has craftz, which goes in craftz.config.ts",
    );
    // The hold moves as it is, with nothing to hold here, so the check after the fix names that.
    expect(craftz("fix", dir).stdout).toContain(
      "Changed:\n    craftz.config.ts\n    package.json\n",
    );
    const moved = departuresAt(dir) as { hold?: unknown; codeHealth?: unknown };
    expect([
      "craftz" in (JSON.parse(readFileSync(file, "utf8")) as object),
      moved.hold,
      moved.codeHealth !== undefined,
    ]).toEqual([false, { "tools-tsconfig": "A tool writes its own." }, true]);
  } finally {
    writeFileSync(file, original);
    writeFileSync(departures, before);
  }
}, 30_000);

test("a held rule with several differences is one line, and --all lists each", () => {
  const departures = join(dir, "craftz.config.ts");
  const tsFile = join(dir, "tsconfig.json");
  const [before, tsText] = [readFileSync(departures, "utf8"), readFileSync(tsFile, "utf8")];
  try {
    holding({ "tools-tsconfig": "A tool writes its own." });
    writeFileSync(tsFile, JSON.stringify({ compilerOptions: {}, include: ["src"] }));
    const lines = (stdout: string) =>
      stdout.split("\n").filter((l) => l.includes("tools-tsconfig"));
    const short = craftz("check", dir);
    expect(short.status).toBe(0);
    expect(lines(short.stdout)).toHaveLength(1);
    expect(lines(short.stdout)[0]).toMatch(/, and \d+ more; held: A tool writes its own\./);
    const all = craftz("check", "--all");
    expect(lines(all.stdout).length).toBeGreaterThan(1);
  } finally {
    writeFileSync(departures, before);
    writeFileSync(tsFile, tsText);
  }
}, 30_000);

test("upgrade leaves craftz itself to pnpm bump", () => {
  const root = join(import.meta.dirname, "..");
  const upgraded = spawnSync("node", ["src/cli.ts", "upgrade"], { cwd: root, encoding: "utf8" });
  expect(upgraded.status).toBe(1);
  expect(upgraded.stderr).toContain("pnpm bump");
});

test("release asks for a version before it reads GitHub", () => {
  const released = craftz("release", "next");
  expect(released.status).toBe(1);
  expect(released.stderr).toContain("craftz release <X.Y.Z>");
});

test("help reads usage from the package", () => {
  const one = craftz("help", "deps");
  expect([one.status, one.stdout]).toEqual([0, expect.stringContaining("## What's installed")]);
  const none = craftz("help", "nothing");
  expect([none.status, none.stderr]).toEqual([1, expect.stringContaining("no command `nothing`")]);
});

// Each command and script reads its arguments with `reading`, so every one is read here in one
// process, and the tests below start the CLI only to show it prints and exits what that gives.
const names = [
  ...commands().commands.map((c) => c.id as Command),
  ...(Object.keys(SCRIPTS) as Script[]),
];

test("every command and script gives its help for --help, and -h is the same flag", () => {
  for (const name of names) {
    for (const flag of ["--help", "-h"]) {
      const read = reading(name, [flag]);
      expect([name, flag, "help" in read && read.help]).toEqual([
        name,
        flag,
        expect.stringContaining(name in SCRIPTS ? `pnpm ${name}` : `craftz ${name}`),
      ]);
    }
  }
});

test("every command and script refuses an option it doesn't take and the word help, in a line", () => {
  // Each runs in a repository, so one that read the word as a folder or a title would act on it.
  for (const name of names) {
    for (const arg of ["--nope", "-x", "help"].filter(
      (it) => !(name === "help" && it === "help"),
    )) {
      const read = reading(name, [arg]);
      const refused = "refused" in read ? read.refused : "";
      expect([name, arg, refused.trim() !== "", refused.includes("\n")]).toEqual([
        name,
        arg,
        true,
        false,
      ]);
      // The word help is refused with what to run instead, since that is what was being looked for.
      if (arg === "help") {
        expect([name, refused]).toEqual([
          name,
          expect.stringMatching(/no help word\. Run `[^`]+ --help` for what it does/),
        ]);
      }
    }
  }
});

test("the CLI prints a command's help and exits 0, and a refusal on stderr with 1", () => {
  for (const [id, flag] of [
    ["check", "--help"],
    ["pr", "-h"],
  ] as const) {
    const out = craftz(id, flag);
    expect([id, out.status, out.stdout]).toEqual([id, 0, expect.stringContaining(`craftz ${id}`)]);
  }
  for (const [id, arg] of [
    ["gone", "--nope"],
    ["fix", "help"],
  ] as const) {
    const out = craftz(id, arg);
    // A refusal is one line, not a stack trace.
    expect([id, out.status, /node:|\n\s+at |<anonymous_script>/.test(out.stderr)]).toEqual([
      id,
      1,
      false,
    ]);
    expect(out.stderr).toContain(`${id} --help`);
  }
});

test("align and bump print their help, and refuse what they don't take, before any run", () => {
  const root = join(import.meta.dirname, "..");
  const align = (...args: string[]) =>
    spawnSync("node", ["src/align.ts", ...args], { cwd: root, encoding: "utf8", timeout: 20_000 });
  const aligned = align("--help");
  expect([aligned.status, aligned.stdout]).toEqual([
    0,
    expect.stringContaining("pnpm align --candidate"),
  ]);
  // `pnpm bump` runs align.ts with craftz first, which reads the rest as bump's.
  const bumped = align("craftz", "-h");
  expect([bumped.status, bumped.stdout]).toEqual([
    0,
    expect.stringContaining("The reference pins the versions"),
  ]);
  // A flag align doesn't take is refused, since it would read as a name.
  const refused = align("--nope");
  expect([refused.status, refused.stderr]).toEqual([
    1,
    expect.stringContaining("pnpm align --help"),
  ]);
}, 30_000);

test("the word help after pr or release is an error, and never starts a branch", () => {
  const pr = craftz("pr", "help");
  expect([pr.status, pr.stderr]).toEqual([1, expect.stringContaining("pnpm pr --help")]);
  const dashed = craftz("pr", "--", "help");
  expect(dashed.status).toBe(1);
  const release = craftz("release", "help");
  expect([release.status, release.stderr]).toEqual([
    1,
    expect.stringContaining("pnpm craftz release --help"),
  ]);
}, 30_000);

test("pr wants one title, in words, before it touches git", () => {
  const both = craftz("pr", "--title", "one", "two");
  expect([both.status, both.stderr]).toEqual([1, expect.stringContaining("Give a title once")]);
  const none = craftz("pr", "--wait");
  expect([none.status, none.stderr]).toEqual([1, expect.stringContaining("Give a title once")]);
  const empty = craftz("pr", "--title", "!!!");
  expect([empty.status, empty.stderr]).toEqual([
    1,
    expect.stringContaining("no letters or digits"),
  ]);
}, 30_000);
