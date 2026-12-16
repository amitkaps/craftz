/** @prose
 * # Align
 *
 * Brings repositories in line with the released craftz: `pnpm align` does every one
 * [listed](survey.ts) by its topic, and `pnpm align markz` does one. It needs `gh` logged in as
 * the owner, since it writes the settings each repository's CI can't read without a login.
 *
 * `pnpm bump` runs it on craftz alone, which moves the reference to the newest versions. That
 * comes before a release, and `pnpm align` after it, so a release carries the newest versions
 * and the others take them as soon as it's out. [A bump](updates.ts#a-bump) says how one is previewed first.
 *
 * Each repository gets two things. Its settings outside the files, on GitHub and on its Worker,
 * are written directly and read back by [apply.ts](apply.ts), since there's no file to review. Its files
 * change in a pull request, from a fresh clone of `main` in a temporary folder, so a checkout on
 * a branch of its own is never touched. The pull request opens only when `verify` passes, with
 * auto-merge on, so CI merges it. One that fails leaves its clone and log for a look, and the
 * rest are removed once they've merged.
 *
 * Running it twice changes nothing the second time, and a repository already in line gets no
 * pull request. A run waits for its pull requests to merge, then brings each checkout beside
 * craftz to `main`.
 *
 * `--local` stops each repository before anything leaves the laptop: no push, no pull request and
 * no settings written. Its clone keeps the changes, with `verify` run, so they can be read or
 * compared with another run, and its settings are read and listed where they've drifted.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkSettings, writeSettings } from "./apply.ts";
import { catchUp } from "./gone.ts";
import { heldIn } from "./rules/shared.ts";
import { CRAFTZ, OWNER, TOOLS, capture, readPkg } from "./reference.ts";
import { next, report, row, type Step } from "./report.ts";
import { SELF, type State, findings, sh, versionsIn } from "./clone.ts";
import { update, updateReference } from "./updates.ts";
import { merge, open } from "./pulls.ts";
import { repos } from "./survey.ts";
import { keep, temporary } from "./temp.ts";
import { type Run, upgrade } from "./upgrade.ts";
import { workerIn } from "./worker.ts";
import { cloudflareLogin, githubLogin } from "./settings.ts";
import { parsed } from "./args.ts";

// What the script is asked for is read before anything else, since a run clones every repository
// and opens pull requests. `bump` is this script with craftz as the one repository.
const script = process.argv[2] === SELF ? "bump" : "align";
const given = parsed(script, process.argv.slice(script === "bump" ? 3 : 2));

if (!githubLogin()) {
  console.error("pnpm align needs gh logged in as the owner.");
  process.exit(1);
}
const noCloudflare = cloudflareLogin();
if (noCloudflare) console.log(`not written: the Workers' build settings, since ${noCloudflare}`);

const candidate = given.flag("candidate");
// A bump previews unless it's told to push, and an align pushes unless it's told not to.
const local = candidate || (script === "bump" ? !given.flag("push") : given.flag("local"));
const take = (given.text("take") ?? "").split(",").filter(Boolean);
const named = script === "bump" ? [SELF] : given.words;
const targets = named.length ? named : await repos();
const work = temporary("craftz-align-");
if (candidate) process.env.CRAFTZ_PACKED = "1";
const tarball = candidate ? pack() : undefined;
const many = targets.length > 1 ? "repositories" : "repository";
console.log(
  `align${candidate ? " --candidate" : ""}: ${targets.length} ${many}, to ${candidate ? "this checkout, packed" : "the latest craftz"}`,
);

/** @prose
 * # Another repository
 *
 * Each clone installs first, as any fresh clone does, which runs its `prepare`, like base's
 * generated types. `pnpm add` doesn't run it.
 *
 * Then it takes the steps of
 * [`craftz upgrade`](upgrade.ts), from this checkout, since a repository on an older craftz has no
 * such command. The fix still runs from the version just added. So the rules it's fixed to are the
 * ones it moves to, and a change in craftz reaches nobody until it's released.
 *
 * The fix brings that version's holds, like base's TypeScript, and changes nothing that's in line
 * already. What it leaves to do by hand fails `verify`, which runs `craftz check`.
 */
async function alignTo(dir: string, repo: string, log: string[], byHand: Run): Promise<string[]> {
  if (repo === SELF) {
    const std = join(dir, "reference");
    const majors = await updateReference(std, log, take);
    await sh(dir, log, "pnpm", "install");
    // In a process of its own, since the Workers' date is read as craftz loads, before the bump
    // moves `workerd.json`, and a fix run here would write the old one.
    await byHand("node", "src/cli.ts", "fix");
    return [...majors, ...(await update(dir, log, [...TOOLS, "vite-plus"]))];
  }
  await sh(dir, log, "pnpm", "install");
  // Its fix fails on what's left by hand, which the run lists and goes past.
  await upgrade(
    (command, ...args) =>
      args[0] === "run" ? byHand(command, ...args) : sh(dir, log, command, ...args),
    tarball,
  );
  return update(dir, log, [...TOOLS, "vite-plus", CRAFTZ]);
}

/** @prose
 * # The pull request
 *
 * After the changes, the clone writes its lockfile afresh, checks it the way CI does, writes the
 * format and lint fixes, and runs `verify`. A clean tree means the repository was already in line.
 *
 * pnpm keeps what a lockfile holds, so an optional peer that nothing installs any more, like
 * esbuild once Vite+ moved to Rolldown, stayed with its binaries, and `pnpm dedupe` kept it too.
 * So the lockfile and `node_modules` are removed and installed again, on every run, and every
 * nested package moves within pnpm's one-day wait, as the tools do.
 *
 * The pull request lists every version that moved, read from `package.json` before and after, the
 * dependencies a fix removed, and the majors left for review.
 *
 * The repositories clone and install side by side, but `verify` runs one at a time. markz's
 * timing tests failed when five ran at once, since they measured a busy machine, not the code.
 */
const PACKAGE_FILES = ["package.json", "pnpm-lock.yaml", "reference/package.json"];

/** @prose
 * # A candidate
 *
 * `pnpm align --candidate` tries this checkout on every repository before it's released. It packs
 * craftz, as `pnpm publish` would, and moves each clone to the tarball in place of npm's latest.
 * It's local, since a pull request can't install a tarball on a laptop.
 *
 * Each repository then lists what it leaves by hand, which is what the release's notes say to do.
 * A trial repository shows what the release writes into a new one, as [The trial](#the-trial)
 * says.
 */
function pack(): string {
  const root = join(import.meta.dirname, "..");
  execFileSync("pnpm", ["pack", "--pack-destination", work], { cwd: root, stdio: "pipe" });
  const file = readdirSync(work).find((name) => name.endsWith(".tgz"));
  if (!file) throw new Error("pnpm pack wrote no tarball");
  return join(work, file);
}

/** @prose
 * # Progress
 *
 * Each step runs for every repository before the next one starts, so it prints as one line, with
 * a dot as each repository ends it and the step's time at the end. The report that follows is in
 * [report.ts](report.ts).
 *
 * A run takes about a minute longer than one that lets a fast repository verify while a slow one
 * upgrades, since `verify` runs one at a time either way. The dots go to stderr, so the report on
 * stdout reads the same whether or not they're shown.
 */
const seconds = (since: number): string => `${Math.round((Date.now() - since) / 1000)}s`;

// One step for every repository given, side by side unless `serial`. A repository that fails it
// gets `✗`, and drops out of the steps after it.
// A step's name as it prints, the report's column it fills, and whether it runs one at a time.
type Phase = { label: string; step?: Step; serial?: boolean };

async function phase(
  { label, step, serial = false }: Phase,
  going: State[],
  task: (state: State) => Promise<void>,
): Promise<void> {
  if (!going.length) return;
  const began = Date.now();
  process.stderr.write(label.padEnd(12));
  const one = async (state: State) => {
    const start = Date.now();
    let threw = false;
    try {
      await task(state);
      if (step && !state.cells[step]) state.cells[step] = seconds(start);
    } catch (error) {
      threw = true;
      writeFileSync(join(work, `${state.repo}.log`), state.log.join("\n"));
      state.status = "failed";
      state.failed = (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
      if (step) state.cells[step] = "✗";
    }
    process.stderr.write(threw || (step && state.cells[step] === "✗") ? "✗" : ".");
  };
  if (serial) for (const state of going) await one(state);
  else await Promise.all(going.map(one));
  process.stderr.write(`${" ".repeat(targets.length - going.length)}  ${seconds(began)}\n`);
}

const states: State[] = targets.map((repo) => ({
  ...row(repo),
  dir: join(work, repo),
  log: [],
  before: {},
}));
const going = () => states.filter((state) => !state.status);

// Runs a step that leaves what it finds by hand in the row, and goes past it.
const byHand =
  (state: State): Run =>
  (command, ...args) =>
    sh(state.dir, state.log, command, ...args).catch(async (error: unknown) => {
      for (const found of await findings(error, state.dir)) {
        if (!state.byHand.includes(found)) state.byHand.push(found);
      }
    });

await phase({ label: "cloning", step: "clone" }, going(), async ({ dir, log, repo }) => {
  await sh(work, log, "gh", "repo", "clone", `${OWNER}/${repo}`, dir, "--", "--quiet");
});

await phase({ label: "upgrading", step: "upgrade" }, going(), async (state) => {
  state.before = versionsIn(state.dir, state.repo);
  state.review = await alignTo(state.dir, state.repo, state.log, byHand(state));
  const settings = join(state.dir, "pnpm-workspace.yaml");
  if (existsSync(settings)) {
    state.held = heldIn(readFileSync(settings, "utf8")).held.map(
      ({ name, reason }) => `${name}: ${reason || "no reason given"}`,
    );
  }
});

await phase({ label: "installing", step: "install" }, going(), async (state) => {
  const { dir, log, repo } = state;
  rmSync(join(dir, "pnpm-lock.yaml"), { force: true });
  rmSync(join(dir, "node_modules"), { recursive: true, force: true });
  await sh(dir, log, "pnpm", "install");
  await sh(dir, log, "pnpm", "install", "--frozen-lockfile");
  await byHand(state)("pnpm", "run", "fix");

  // trimEnd, since each line opens with a status column that may be a space.
  const changed = (await sh(dir, log, "git", "status", "--porcelain")).trimEnd();
  if (!changed && !state.byHand.length) {
    state.status = "in line";
    state.cells.verify = "in line";
    return;
  }
  const after = versionsIn(dir, repo);
  state.moved = [...new Set([...Object.keys(after), ...Object.keys(state.before)])]
    .filter((name) => state.before[name] !== after[name])
    .map((name) => ({ name, from: state.before[name], to: after[name] }));
  state.files = changed
    .split("\n")
    .filter(Boolean)
    .filter((line) => !PACKAGE_FILES.includes(line.slice(3)))
    .map((line) => `${line.slice(3)} ${line.startsWith(" D") ? "deleted" : "from craftz"}`);
  // Staged first, so verify sees what the commit will hold: a check that lists files with git,
  // like prose's lexer test, would otherwise still find the ones a fix deleted.
  await sh(dir, log, "git", "add", "-A");
});

await phase({ label: "verifying", step: "verify", serial: true }, going(), async (state) => {
  await byHand(state)("pnpm", "run", "verify");
  if (!state.byHand.length) return;
  writeFileSync(join(work, `${state.repo}.log`), state.log.join("\n"));
  state.status = "left by hand";
  state.cells.verify = "✗";
});

/** @prose
 * # The trial
 *
 * A candidate run also starts a repository, as `pnpm new trial --package --site static` does, with
 * the tarball in place of npm's craftz ([new.ts](new.ts)). A package with a site has every file
 * `new` writes, so the trial shows what the release writes into a new repository, which no
 * existing one shows. Its `verify` runs after the others', one at a time as theirs do.
 *
 * It's written in the run's folder and kept there, with its log when it fails. The run names the
 * folder, to read against what the release is for.
 */
const trial = candidate ? await tryTrial() : undefined;

async function tryTrial(): Promise<{ ok: boolean; line: string }> {
  const dir = join(work, "trial");
  const log: string[] = [];
  const began = Date.now();
  process.stderr.write("trial".padEnd(12));
  // Loaded only here, since it brings the formatter.
  const { create } = await import("./new.ts");
  const start = { package: true, site: true, private: false, internal: false };
  try {
    const inTrial = (command: string, ...args: string[]) => sh(dir, log, command, ...args);
    await create(dir, { name: "trial", description: "A trial.", start }, inTrial, tarball);
    process.stderr.write(`.  ${seconds(began)}\n`);
    return { ok: true, line: `✓ trial verified, in ${dir}` };
  } catch (error) {
    const file = join(work, "trial.log");
    writeFileSync(file, log.join("\n"));
    process.stderr.write(`✗  ${seconds(began)}\n`);
    const why = error instanceof Error ? error.message.split("\n")[0] : String(error);
    return { ok: false, line: `✗ trial: ${why}, its log in ${file}` };
  }
}

if (!local) await phase({ label: "opening" }, going(), open);

/** @prose
 * # Settings
 *
 * GitHub's settings are written for every repository, with each rule's fix on GitHub, like
 * `github-rules`, and a site's Worker settings when `cf` is logged in.
 *
 * Whether a repository is a package, and the name of its Worker, are read from the clone, after
 * its pull request, so they're what `main` is about to hold. Classic branch protection is removed
 * without asking, since these repositories are ones the rules already own. With `--local`, the
 * settings are only read.
 */
async function settings(repo: string): Promise<string[]> {
  const dir = join(work, repo);
  const pkg = existsSync(join(dir, "package.json")) ? readPkg(dir) : {};
  // align says once, at the start, why the Workers aren't written.
  const site = noCloudflare ? undefined : workerIn(dir);
  const lines = local
    ? await checkSettings({ repo, pkg, site })
    : await writeSettings({ repo, pkg, site }, true);
  return lines.map((line) => line.text);
}

const settled = states.filter((state) => !state.status || state.status === "in line");
await phase({ label: "settings" }, settled, async (state) => {
  state.settings = await settings(state.repo);
});
for (const state of states) state.status ??= "verified";

console.log(["", ...report(states)].join("\n"));
if (trial) console.log(`\n${trial.line}`);
let failed = states.some((state) => state.status !== "verified" && state.status !== "in line");
failed ||= trial?.ok === false;

const opened = states.filter((state) => state.pr);
await phase({ label: "merging" }, opened, async (state) => {
  const problem = await merge(state);
  if (problem) throw new Error(problem);
});
const problems = opened
  .filter((state) => state.status === "failed")
  .map(({ repo, failed }) => `✗ ${repo}: ${failed}`);
const behind = opened
  .filter((state) => state.updates)
  .map(({ repo, updates = 0 }) => {
    const times = updates > 1 ? `, ${updates} times` : "";
    return `↻ ${repo} fell behind main, so CI ran again${times}`;
  });
const superseded = opened
  .filter((state) => state.superseded)
  .map(({ repo }) => `↷ ${repo} moved on main another way, so its pull request closed`);
if (opened.length) {
  console.log(
    [
      "",
      ...behind,
      ...superseded,
      ...problems,
      `${problems.length ? "✗" : "✓"} ${opened.length - problems.length - superseded.length} merged`,
    ].join("\n"),
  );
}
failed ||= problems.length > 0;

/** @prose
 * # The checkouts
 *
 * The clones are fresh, so the checkouts beside craftz are left on an old `main`, or on a branch
 * that merged. Once the merges land, each one is brought to `main` and pulled, and its merged
 * branches are deleted ([gone.ts](gone.ts)).
 *
 * One with uncommitted changes, or on a branch that hasn't merged, is kept as it is, and the
 * report says so. `--local` merges nothing, so it leaves them alone.
 */
if (!local) {
  const root = capture("git", ["rev-parse", "--show-toplevel"]).trim();
  const checkouts = targets
    .map((repo) => ({ repo, dir: repo === SELF ? root : join(dirname(root), repo) }))
    .filter(({ dir }) => existsSync(join(dir, ".git")));
  const width = Math.max(0, ...checkouts.map(({ repo }) => repo.length));
  const lines = checkouts.map(({ repo, dir }) => {
    let said: string;
    try {
      said = catchUp(dir);
    } catch (error) {
      said = `kept, since ${(error as Error).message.split("\n")[0]}`;
    }
    return `  ${repo.padEnd(width)}  ${said}`;
  });
  if (lines.length) console.log(["", "Checkouts", ...lines].join("\n"));
}

/** @prose
 * # The clones
 *
 * Each clone is a gigabyte or more with its `node_modules`, so a run removes the ones nobody needs to
 * read: a repository whose pull request merged, or one already in line. A failed one keeps its clone
 * and log, and `--local` keeps them all. The folder goes once it's empty, and is printed otherwise.
 */
if (!local) {
  for (const state of states) {
    if (state.status === "verified" || state.status === "in line") {
      rmSync(state.dir, { recursive: true, force: true });
    }
  }
}
if (readdirSync(work).length) {
  keep(work);
  console.log(`\nclones and logs in ${work}`);
}
// `pnpm bump` is read before a release, often by an agent, so it ends by saying what to do.
if (targets.length === 1 && targets[0] === SELF && !candidate) {
  const steps = next(states, local);
  if (steps.length) console.log(["", ...steps].join("\n"));
}
process.exitCode = failed ? 1 : 0;
