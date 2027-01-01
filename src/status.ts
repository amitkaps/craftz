/** @prose
 * # What's live
 *
 * `craftz status` reads what a repository has out in the world, where `check` reads its files and
 * `settings` its setup. Each line is one thing, marked `✓` or `✗`, and it exits 1 when any is
 * `✗`, so it can be waited on after a merge or a release.
 *
 * - **CI**: the latest run on `main` of each workflow, like CI and Release.
 * - **Pull requests**: how many are open.
 * - **npm**, for a package: the version npm serves as `latest`, next to the one in
 *   `package.json` on `main`, not the clone's, which may not be pulled. A version npm doesn't have yet is waiting to be released or approved, which
 *   is said, not marked.
 * - **The release**, for a package: the latest one on GitHub, its tag and when. The summary that
 *   opens its notes prints after the lines, so an agent reads what the release did where it
 *   already looks.
 * - **The build**, for a site: the Worker's latest build, its outcome, commit and deploy command.
 *   One still running is said, not marked.
 * - **The addresses**, for a site: the domain answers, and `workers.dev` doesn't when the config
 *   turns it off. A site behind Cloudflare Access answers with a redirect to its login, which
 *   counts as answering.
 * - **The audience**, for a site: public, or internal behind Access, read as
 *   [Access](settings.ts#access) says. Either is fine, and saying which means a site meant to be
 *   internal doesn't go public unseen. An Access application with no policy is marked.
 *
 * The [notes](notes.ts) follow the lines, like a newer craftz or a `verify` over its target.
 *
 * `--log` prints the latest build's log after, which is where a failed deploy says why, and
 * `--notes` prints the latest release's notes in full. `--timing` prints what the last pull
 * requests took, as [Timing](timing.ts#timing) says.
 *
 * It needs `gh` logged in, and cf logged in for a site, the version
 * [Which cf runs](settings.ts#which-cf-runs) says. What can't be read is said, and marked `✗`,
 * rather than taken as fine.
 */
import { accessDrift, cf, cloudflareLogin, workerTag } from "./settings.ts";
import { pages } from "./github.ts";
import { OWNER, gh, onMain, type Pkg, VERSIONED, pkgIn } from "./reference.ts";
import type { Worker } from "./worker.ts";
import { whyInShort, whyOf } from "./shape.ts";
import { type Read, anything, listOf, object, orNull, text } from "./readers.ts";

/** One line of the status: what it is, what was found, and whether it's fine. */
export type Line = { what: string; found: string; ok: boolean };

const RUN = object({ workflowName: text, conclusion: text, status: text, headSha: text });
type Run = Read<typeof RUN>;
const RELEASE = object({ tagName: text, publishedAt: text, body: text });
type Release = Read<typeof RELEASE>;
const TRIGGER = object({}, { commit_hash: text, deploy_command: text });
const BUILD = object(
  { build_uuid: text, status: text, build_outcome: orNull(text), created_on: text },
  { build_trigger_metadata: TRIGGER },
);
type Build = Read<typeof BUILD>;

const short = (sha = ""): string => sha.slice(0, 7);

// A time to the minute, in UTC, as Cloudflare gives it.
const when = (iso: string): string => `${iso.slice(0, 16).replace("T", " ")} UTC`;

// The latest run of each workflow on main, newest first as gh lists them.
export function runsIn(runs: Run[]): Line[] {
  const latest = new Map<string, Run>();
  for (const run of runs) if (!latest.has(run.workflowName)) latest.set(run.workflowName, run);
  return [...latest.values()].map((run) => {
    const done = run.status === "completed";
    const found = done
      ? `${run.conclusion} on ${short(run.headSha)}`
      : `${run.status} on ${short(run.headSha)}`;
    // A run that's going hasn't failed, and one that was skipped has nothing to do.
    const ok = !done || ["success", "skipped", "neutral"].includes(run.conclusion);
    return { what: run.workflowName, found, ok };
  });
}

/** @prose
 * # The build's line
 *
 * The line is the Worker's latest build. One still going after 20 minutes is stuck and fails.
 *
 * Twenty is twice the 10 minutes at which CI stops its job. When the latest build isn't a success,
 * the line also names the live one, the last that succeeded. So a run of failed builds shows how
 * old the site is.
 */
const STUCK_MINUTES = 20;

export function buildIn(builds: Build[], now: Date): Line {
  const [build] = builds;
  if (!build) return { what: "build", found: "none yet", ok: false };
  const meta = build.build_trigger_metadata ?? {};
  const commit = meta.commit_hash ? ` on ${short(meta.commit_hash)}` : "";
  const with_ = meta.deploy_command ? `, deployed with ${meta.deploy_command}` : "";
  if (build.status !== "stopped") {
    const minutes = (now.getTime() - Date.parse(build.created_on)) / 60_000;
    const stuck = minutes >= STUCK_MINUTES;
    const found = `${build.status}${commit}, started ${when(build.created_on)}`;
    return {
      what: "build",
      found: `${found}${stuck ? `, stuck for ${STUCK_MINUTES} minutes or more` : ""}${liveIn(builds)}`,
      ok: !stuck,
    };
  }
  const outcome = build.build_outcome ?? "unknown";
  if (outcome === "success")
    return {
      what: "build",
      found: `success${commit}, ${when(build.created_on)}${with_}`,
      ok: true,
    };
  return {
    what: "build",
    found: `${outcome}${commit}, ${when(build.created_on)}${liveIn(builds)}`,
    ok: false,
  };
}

// The build that's live, the last that succeeded, when the latest isn't it.
function liveIn(builds: Build[]): string {
  const live = builds.find((it) => it.build_outcome === "success");
  if (!live) return ", and no build listed has succeeded";
  const hash = live.build_trigger_metadata?.commit_hash;
  return `, and live is ${hash ? short(hash) : "a build"}, from ${when(live.created_on)}`;
}

/** What npm serves as latest, next to the version in package.json on main. */
export function npmIn(latest: string | undefined, version: string | undefined): Line {
  if (!latest) return { what: "npm", found: "not published", ok: true };
  if (latest === version)
    return { what: "npm", found: `${latest}, as package.json on main`, ok: true };
  return {
    what: "npm",
    found: `${latest}, and package.json on main is at ${version}, not released yet`,
    ok: true,
  };
}

/** The latest release, as a line, with the summary that opens its notes. */
export function releaseIn(release: Release | undefined): { line: Line; summary?: string } {
  if (!release) return { line: { what: "GitHub release", found: "none yet", ok: true } };
  const first = release.body.trim().split(/\n\s*\n/)[0] ?? "";
  // GitHub's generated notes open with a comment or a heading, and a summary is written above.
  const summary = /^(<!--|#)/.test(first) ? undefined : first;
  const line = {
    what: "GitHub release",
    found: `${release.tagName}, ${when(release.publishedAt)}`,
    ok: true,
  };
  return summary ? { line, summary } : { line };
}

// Whether an address answers, without following a redirect: a site behind Access redirects to
// its login.
async function answers(url: string): Promise<number | string> {
  try {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return response.status;
  } catch (error) {
    return whyOf(error);
  }
}

async function addresses(site: Worker, dev?: string): Promise<Line[]> {
  const lines: Line[] = [];
  const [domainCode, devCode] = await Promise.all([
    site.domain ? answers(`https://${site.domain}/`) : undefined,
    dev ? answers(dev) : undefined,
  ]);
  if (site.domain && domainCode !== undefined) {
    const code = domainCode;
    const ok = typeof code === "number" && code < 400;
    lines.push({ what: site.domain, found: String(code), ok });
  }
  if (dev && devCode !== undefined) {
    const code = devCode;
    // Off means no answer: Cloudflare's 404 for a Worker with workers.dev turned off.
    const ok = site.workersDev ? typeof code === "number" && code < 400 : code === 404;
    lines.push({
      what: "workers.dev",
      found: `${code}${site.workersDev ? "" : ", turned off"}`,
      ok,
    });
  }
  return lines;
}

/** Who the site is for, as Access says. */
function audienceOf(site: Worker): Line {
  const access = accessDrift(site);
  if (access.drift.length) return { what: "audience", found: access.drift.join("; "), ok: false };
  return {
    what: "audience",
    found: access.public ? "public, with no Access application" : "internal, behind Access",
    ok: true,
  };
}
/** Everything live about one repository, the latest build's id for `--log`, and the release. */
export async function status(
  repo: string,
  pkg: Pkg,
  site?: Worker,
): Promise<{ lines: Line[]; build?: string; release?: Release; summary?: string }> {
  const lines = githubLines(repo);
  let out: { release?: Release; summary?: string } = {};
  if (!pkg.private && pkg.name) {
    lines.push(await npmLine(repo, pkg.name));
    const release = latestRelease(repo);
    const read = releaseIn(release);
    lines.push(read.line);
    out = { ...(release ? { release } : {}), ...(read.summary ? { summary: read.summary } : {}) };
  }
  if (!site) return { lines, ...out };
  const live = await siteLines(site);
  return { lines: [...lines, ...live.lines], ...out, ...(live.build ? { build: live.build } : {}) };
}

// The latest run of each workflow on `main`, and how many pull requests are open.
function githubLines(repo: string): Line[] {
  try {
    const listed: unknown = JSON.parse(
      gh(
        "run",
        "list",
        "-R",
        `${OWNER}/${repo}`,
        "--branch",
        "main",
        "--limit",
        "20",
        "--json",
        "workflowName,conclusion,status,headSha",
      ),
    );
    const runs = listOf(RUN)(listed, "the run list");
    const open = pages("repos/{repo}/pulls?state=open", anything, { repo: `${OWNER}/${repo}` });
    return [...runsIn(runs), { what: "pull requests", found: `${open.length} open`, ok: true }];
  } catch (error) {
    return [
      {
        what: "GitHub",
        found: `couldn't be read: ${whyInShort(error)}`,
        ok: false,
      },
    ];
  }
}

// What npm serves as latest, next to `main`'s version.
async function npmLine(repo: string, name: string): Promise<Line> {
  try {
    const response = await fetch(`https://registry.npmjs.org/${name}/latest`);
    const latest = response.ok ? VERSIONED(await response.json(), name).version : undefined;
    const main = pkgIn(onMain(repo, "package.json").text);
    return npmIn(latest, main.version);
  } catch (error) {
    return { what: "npm", found: `couldn't be read: ${whyOf(error)}`, ok: false };
  }
}

// A site's build, addresses and audience, and its latest build's id.
async function siteLines(site: Worker): Promise<{ lines: Line[]; build?: string }> {
  const login = cloudflareLogin();
  if (login) {
    const build = { what: "build", found: `not read, since ${login}`, ok: false };
    return { lines: [build, ...(await addresses(site))] };
  }
  const found = workerTag(site.name);
  if (!found) {
    const build = { what: "build", found: `no Worker named ${site.name} on Cloudflare`, ok: false };
    return { lines: [build, ...(await addresses(site))] };
  }
  const builds = listOf(BUILD)(cf("builds", "list", "--worker", found.id), "cf's builds");
  const lines = [
    buildIn(builds, new Date()),
    ...(await addresses(site, found.dev)),
    audienceOf(site),
  ];
  return builds[0] ? { lines, build: builds[0].build_uuid } : { lines };
}

// The latest release on GitHub, or none when there isn't one yet.
function latestRelease(repo: string): Release | undefined {
  try {
    const json = gh(
      "release",
      "view",
      "-R",
      `${OWNER}/${repo}`,
      "--json",
      "tagName,publishedAt,body",
    );
    return RELEASE(JSON.parse(json), "the latest release");
  } catch {
    return undefined;
  }
}

// Each line is its time, then its text.
const LOG = object({ lines: listOf(listOf(anything)) });

/** The lines of a build's log. */
export function buildLog(uuid: string): string[] {
  const log = LOG(cf("builds", "logs", uuid), "the build's log");
  return log.lines.map(([, line]) => text(line, "a line of the build's log"));
}
