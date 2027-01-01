/** @prose
 * # What CI took
 *
 * How long a repository's checks take on CI, read from GitHub. The notes on `craftz status` use the
 * latest `verify` and `test:browser` against their targets, and `--timing` explains a slow pull
 * request from the last 30 that merged.
 */
import { stripVTControlCharacters } from "node:util";
import { getAsync, ghAsync, pagesAsync } from "./github.ts";
import { took } from "./pr.ts";
import { OWNER } from "./reference.ts";
import { type Read, anything, listOf, number, object, orNull, text } from "./readers.ts";

/** How long `verify` took on CI and the job it ran in, and the step that ended last in `verify`,
 *  with how far in it ended. */
export type Verified = { seconds: number; job: number; slowest?: { step: string; at: number } };

/** @prose
 * # The slowest step
 *
 * The note on a slow `verify` names the step that ended last, read from the times on CI's log.
 *
 * `vp run --log grouped` prints each step's output as one group when the step ends, under a line
 * like `── [@amitkaps/craftz#test] ──`. GitHub stamps each line of a job's log with its time. So
 * the last group's time, less the `Verify` step's start, is when the slowest step ended. The steps
 * start together, so that's its time, unless it waits for another, whose time it includes too.
 */
/** The step that ended last in a CI job's `log`, and how many seconds after `start` it ended. The
 *  `all` task that waits for the rest isn't a step. */
export function slowestIn(log: string, start: string): Verified["slowest"] {
  let slowest: Verified["slowest"];
  for (const line of stripVTControlCharacters(log).split("\n")) {
    const group = /^(\S+Z) ── \[(?:[^\]#]*#)?([^\]]+)\] ──/.exec(line);
    if (!group?.[1] || !group[2] || group[2] === "all") continue;
    const at = Math.round((Date.parse(group[1]) - Date.parse(start)) / 1000);
    if (!slowest || at >= slowest.at) slowest = { step: group[2], at };
  }
  return slowest;
}

// The id of a workflow's latest run that passed, on pull requests only when `event` says so.
async function latestPassing(
  repo: string,
  workflow: string,
  event?: string,
): Promise<number | undefined> {
  const listed: unknown = JSON.parse(
    await ghAsync([
      "run",
      "list",
      "-R",
      `${OWNER}/${repo}`,
      "--workflow",
      workflow,
      ...(event ? ["--event", event] : []),
      "--status",
      "success",
      "--limit",
      "1",
      "--json",
      "databaseId",
    ]),
  );
  return listOf(object({ databaseId: number }))(listed, "the run list")[0]?.databaseId;
}

const SPAN = { started_at: text, completed_at: text };
const JOB = object({ id: number, ...SPAN, steps: listOf(object({ name: text, ...SPAN })) });
type Job = Read<typeof JOB>;

// The jobs of a run.
const jobsOf = async (repo: string, id: number): Promise<Job[]> =>
  object({ jobs: listOf(JOB) })(
    await getAsync(`repos/${OWNER}/${repo}/actions/runs/${id}/jobs`),
    `run ${id}`,
  ).jobs;

const secondsOf = (span: { started_at: string; completed_at: string }): number =>
  Math.round((Date.parse(span.completed_at) - Date.parse(span.started_at)) / 1000);

// The step that ended last in a job, or `undefined` where its log can't be read: one GitHub has
// dropped, or a gh without the flag, still leaves the time.
async function slowestOf(repo: string, job: number, start: string): Promise<Verified["slowest"]> {
  try {
    const path = `repos/${OWNER}/${repo}/actions/jobs/${job}/logs`;
    const log = await ghAsync(["api", "--allow-escape-sequences", path]);
    return slowestIn(log, start);
  } catch {
    return undefined;
  }
}

/** What the `Verify` step took in the latest pull request's CI run that passed, or `undefined`
 *  when there's none or GitHub can't be read. A run on a push to `main` only warms the cache, so
 *  it's left out. A log that can't be read leaves out the slowest step. */
export async function verifyTook(repo: string): Promise<Verified | undefined> {
  try {
    const id = await latestPassing(repo, "ci.yml", "pull_request");
    if (id === undefined) return undefined;
    const job = (await jobsOf(repo, id)).find((it) => it.steps.some((s) => s.name === "Verify"));
    const step = job?.steps.find((s) => s.name === "Verify");
    if (!job || !step) return undefined;
    const seconds = secondsOf(step);
    const slowest = await slowestOf(repo, job.id, step.started_at);
    // The step's times are whole seconds and the log's aren't, so a step can't end after it.
    return slowest
      ? { seconds, job: secondsOf(job), slowest: { ...slowest, at: Math.min(slowest.at, seconds) } }
      : { seconds, job: secondsOf(job) };
  } catch {
    return undefined;
  }
}

/** What the `test:browser` step took in the latest `browser` run that passed, in seconds, or `undefined`
 *  when a repository has no `browser` workflow, no run passed, or GitHub can't be read. It's the
 *  latest run on any branch, `main` after a merge or one started by hand. */
export async function browserTook(repo: string): Promise<number | undefined> {
  try {
    const id = await latestPassing(repo, "browser.yml");
    if (id === undefined) return undefined;
    const step = (await jobsOf(repo, id))
      .flatMap((job) => job.steps)
      .find((it) => it.name.includes("test:browser"));
    return step ? secondsOf(step) : undefined;
  } catch {
    return undefined;
  }
}

/** @prose
 * # Timing
 *
 * `--timing` answers "why is this slow?" from the last 30 merged pull requests, rather than from
 * memory. It gives the median and slowest tenth of a CI run and of a pull request from open to
 * merge, and how many were open beside another. That's when one falls behind `main` and runs CI
 * again.
 *
 * Each that took over five minutes is listed with the first reason that fits. A check failed, it
 * fell behind, work was added after it opened, or the merge came minutes after the checks passed,
 * which is GitHub's auto-merge. Otherwise it was left open a while.
 *
 * A run belongs to a pull request when it ran on one of its commits. A pull request fell behind
 * when it holds a commit with two parents after it opened, which is GitHub's update from `main`. Both are read from GitHub's REST API, not guessed from titles and times.
 *
 * After them come the steps. For each workflow it gives the median of every step over its last five
 * runs that passed, in the order a run takes them, and the slowest. A step is as named in the
 * workflow, which is why [the rules](https://craftz.amitkaps.com/docs/rules.md#ci) name each one.
 */
/** A merged pull request, as REST gives it. */
export type Merged = {
  number: number;
  createdAt: string;
  mergedAt: string;
  commits: { oid: string; committedDate: string; parents: number }[];
};
/** A workflow run on a pull request, as `gh run list` gives it. */
const PR_RUN = {
  workflowName: text,
  headSha: text,
  conclusion: text,
  startedAt: text,
  updatedAt: text,
};
const PR_RUNS = listOf(object({ ...PR_RUN, databaseId: number }));
export type PrRun = { [K in keyof typeof PR_RUN]: string };

const SLOW = 5 * 60_000;
const at = (iso: string): number => Date.parse(iso);
const quantile = (sorted: number[], f: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] ?? 0;
const spread = (spans: number[]): string => {
  const sorted = [...spans].sort((a, b) => a - b);
  return `median ${took(quantile(sorted, 0.5))}, slowest tenth ${took(quantile(sorted, 0.9))}`;
};

/** What the pull requests took, as lines to print, and why each slow one was slow. */
export function timingIn(prs: Merged[], runs: PrRun[]): string[] {
  if (!prs.length) return ["No merged pull requests to time."];
  const ci = runs
    .filter((run) => run.workflowName === "CI" && run.conclusion === "success")
    .map((run) => at(run.updatedAt) - at(run.startedAt));
  const open = (pr: Merged) => at(pr.mergedAt) - at(pr.createdAt);
  const beside = (pr: Merged) =>
    prs.some(
      (other) =>
        other !== pr &&
        at(other.createdAt) < at(pr.mergedAt) &&
        at(other.mergedAt) > at(pr.createdAt),
    );
  const overlapped = prs.filter(beside).length;
  const slow = prs
    .filter((pr) => open(pr) > SLOW)
    .map((pr) => {
      // A run is the pull request's when it ran on one of its commits.
      const shas = new Set(pr.commits.map((commit) => commit.oid));
      const own = runs.filter((run) => shas.has(run.headSha));
      const later = pr.commits.filter((commit) => at(commit.committedDate) > at(pr.createdAt));
      // An update from main is a commit with two parents, not work.
      const updated = later.some((commit) => commit.parents > 1);
      const passed = Math.max(0, ...own.map((run) => at(run.updatedAt)));
      const why = own.some((run) => run.conclusion === "failure")
        ? "a check failed"
        : updated
          ? "fell behind main, and CI ran again"
          : later.length
            ? "work was added after it opened"
            : passed && at(pr.mergedAt) - passed > 2 * 60_000
              ? `merged ${took(at(pr.mergedAt) - passed)} after its checks passed`
              : "left open a while";
      return `#${pr.number} ${took(open(pr))}, ${why}`;
    });
  const rows: [string, string][] = [
    ["CI run", ci.length ? spread(ci) : "no runs read"],
    ["open to merge", spread(prs.map(open))],
    ["beside another", `${overlapped} of ${prs.length}`],
    ...slow.map((line, i): [string, string] => [i ? "" : "over 5m", line]),
  ];
  return [
    `Timing, over the last ${prs.length} merged pull requests:`,
    ...rows.map(([what, found]) => `    ${what.padEnd(14)}  ${found}`),
  ];
}

/** A step of a job on CI, as REST gives it. */
const JOB_STEP = object({
  name: text,
  started_at: orNull(text),
  completed_at: orNull(text),
});
export type JobStep = Read<typeof JOB_STEP>;
/** A passing run's jobs, with the name of the workflow it belongs to. */
export type RunSteps = { workflow: string; steps: JobStep[] };

/** The median of each step over runs that passed, as one row to print for each workflow, in the
 *  order a run takes them, and the slowest step on its own row. GitHub's own steps, like setting
 *  up the job, aren't ours to speed up. */
export function stepsIn(runs: RunSteps[]): string[] {
  const rows: [string, string][] = [];
  for (const workflow of new Set(runs.map((run) => run.workflow))) {
    const own = runs.filter((run) => run.workflow === workflow);
    const spans = new Map<string, number[]>();
    for (const run of own)
      for (const step of run.steps) {
        if (!step.started_at || !step.completed_at) continue;
        if (/^(Set up job|Post |Complete job)/.test(step.name)) continue;
        const list = spans.get(step.name) ?? [];
        list.push(at(step.completed_at) - at(step.started_at));
        spans.set(step.name, list);
      }
    const medians = [...spans].map(([name, list]) => {
      const sorted = [...list].sort((a, b) => a - b);
      return [name, quantile(sorted, 0.5)] as const;
    });
    if (!medians.length) continue;
    const slowest = medians.reduce((a, b) => (b[1] > a[1] ? b : a));
    rows.push([workflow, medians.map(([name, ms]) => `${name} ${took(ms)}`).join(", ")]);
    rows.push(["", `slowest: ${slowest[0]}`]);
  }
  return rows.length
    ? [
        "Steps, the median of each over recent runs that passed:",
        ...rows.map(([what, found]) => `    ${what.padEnd(14)}  ${found}`),
      ]
    : [];
}

const CLOSED = listOf(object({ number, created_at: text, merged_at: orNull(text) }));
const COMMIT = object({
  sha: text,
  commit: object({ committer: object({ date: text }) }),
  parents: listOf(anything),
});

type Where = { repo: string };

// The last 30 merged pull requests, oldest first, each with its commits, read side by side since
// they don't depend on each other.
async function mergedPrs(where: Where): Promise<Merged[]> {
  const closed = await getAsync(
    "repos/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100",
    where,
  );
  const merged = CLOSED(closed, "the closed pull requests")
    .filter((pr) => pr.merged_at)
    .slice(0, 30)
    .reverse();
  return Promise.all(
    merged.map(async (pr) => ({
      number: pr.number,
      createdAt: pr.created_at,
      mergedAt: pr.merged_at ?? "",
      commits: (
        await pagesAsync(`repos/{repo}/pulls/${pr.number}/commits?per_page=100`, COMMIT, where)
      ).map((c) => ({
        oid: c.sha,
        committedDate: c.commit.committer.date,
        parents: c.parents.length,
      })),
    })),
  );
}

// The steps of the last five runs of each workflow that passed, each one's jobs read side by side.
function passingSteps(runs: (PrRun & { databaseId: number })[], where: Where): Promise<RunSteps[]> {
  const latest = new Map<string, number[]>();
  for (const run of runs.filter((run) => run.conclusion === "success")) {
    const ids = latest.get(run.workflowName) ?? [];
    if (ids.length < 5) latest.set(run.workflowName, [...ids, run.databaseId]);
  }
  return Promise.all(
    [...latest].flatMap(([workflow, ids]) =>
      ids.map(async (id): Promise<RunSteps> => {
        const jobs = await pagesAsync(
          `repos/{repo}/actions/runs/${id}/jobs?per_page=100`,
          object({ steps: listOf(JOB_STEP) }),
          where,
          ".jobs[]",
        );
        return { workflow, steps: jobs.flatMap((job) => job.steps) };
      }),
    ),
  );
}

/** Reads the last 30 merged pull requests and their runs, and times them. */
export async function timing(repo: string): Promise<string[]> {
  const where = { repo: `${OWNER}/${repo}` };
  const listing = ghAsync([
    "run",
    "list",
    "-R",
    `${OWNER}/${repo}`,
    "--event",
    "pull_request",
    "--limit",
    "200",
    "--json",
    "workflowName,headSha,conclusion,startedAt,updatedAt,databaseId",
  ]);
  const [prs, listed] = await Promise.all([mergedPrs(where), listing]);
  const runs = PR_RUNS(JSON.parse(listed), "the run list");
  return [...timingIn(prs, runs), ...stepsIn(await passingSteps(runs, where))];
}
