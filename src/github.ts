/** @prose
 * # GitHub over REST
 *
 * `pr`, `gone`, `status` and `release` talk to GitHub through `gh api`, never through `gh pr …`
 * or GraphQL.
 * REST works the same on a laptop and in the cloud, so there's one path and no check for where
 * it runs.
 *
 * A Claude Code session in the cloud reaches GitHub through a proxy that refuses GraphQL with a
 * 403, and `gh pr view`, `list`, `create` and `merge` all use it.
 *
 * GraphQL can read in one query what takes REST many, like 30 pull requests with their commits.
 * That alone doesn't earn it a place. A read would need its REST version too, for the cloud, and
 * a laptop would seldom run that one, so it could break unseen. GraphQL is for what REST can't do.
 *
 * Auto-merge is the one thing REST can't do. GitHub offers it only through GraphQL. The cloud's
 * proxy adds a route of its own, `PUT /pulls/{n}/ccr/auto_merge`. Real GitHub answers that with a
 * 404, so `autoMerge` tries it first and falls back to `gh pr merge --auto`, which a laptop can
 * run. Neither asks where it's running.
 *
 * A cloud checkout's remote can be the proxy's, with no `github.com` in it. So the repository is
 * the last two path segments of `origin`'s URL, which holds for both.
 */
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { valueIn } from "./shape.ts";
import { atMost } from "./side.ts";
import {
  type Read,
  type Reader,
  anything,
  flag,
  listOf,
  number,
  object,
  orNull,
  text,
} from "./readers.ts";

/** `owner/name` from a remote's URL, whatever its host: its last two path segments. */
export const slugOf = (url: string): string | undefined => {
  const found = /([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim());
  return found ? `${found[1]}/${found[2]}` : undefined;
};

/** The repository the folder's `origin` names. */
export function repoIn(cwd?: string): string {
  const url = execFileSync("git", ["remote", "get-url", "origin"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const slug = slugOf(url);
  if (!slug) throw new Error(`origin, ${url.trim()}, doesn't name a repository.`);
  return slug;
}

/** A page of 100 pull requests is about a megabyte, past `execFileSync`'s default cap. */
const MAX_BUFFER = 256 * 1024 * 1024;

export type Where = { cwd?: string; repo?: string };

/** The path with `{repo}` filled in, from `origin` only when the path asks for it. */
const filled = (path: string, where: Where): string =>
  path.includes("{repo}") ? path.replace("{repo}", where.repo ?? repoIn(where.cwd)) : path;

/** An error from `gh`, cut to its message: the first line it wrote, with the call it came from. */
function said(call: string, error: unknown): Error {
  const text = String(valueIn(error, "stderr") ?? error).trim();
  return new Error(`${call}: ${text.split("\n")[0]}`);
}

/** Calls the REST API. `{repo}` in the path is `owner/name`, from `origin` unless given. */
export function api(method: string, path: string, body?: object, where: Where = {}): unknown {
  const full = filled(path, where);
  const args = ["api", "--method", method, full, ...(body ? ["--input", "-"] : [])];
  try {
    const out = execFileSync("gh", args, {
      cwd: where.cwd,
      encoding: "utf8",
      input: body ? JSON.stringify(body) : undefined,
      maxBuffer: MAX_BUFFER,
      stdio: ["pipe", "pipe", "pipe"],
    });
    return out.trim() ? (JSON.parse(out) as unknown) : undefined;
  } catch (error) {
    throw said(`${method} ${full}`, error);
  }
}

const listing = (full: string, each: string): string[] => [
  "api",
  "--paginate",
  "--jq",
  `${each} | tojson`,
  full,
];
const parsed = <T>(out: string, read: Reader<T>, at: string): T[] =>
  out
    .split("\n")
    .filter(Boolean)
    .map((line) => read(JSON.parse(line), at));

/** Every item of a list endpoint, across its pages. `each` picks the items from a page, and `read`
 *  checks each one. */
export function pages<T>(path: string, read: Reader<T>, where: Where = {}, each = ".[]"): T[] {
  const full = filled(path, where);
  try {
    const out = execFileSync("gh", listing(full, each), {
      cwd: where.cwd,
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return parsed(out, read, full);
  } catch (error) {
    throw said(`GET ${full}`, error);
  }
}

// GitHub refuses a read with a 429 when too many of one repository's are in progress. In trials of
// 60 commit reads, 30 at once were refused now and then, and 8 or 12 never were. Thirty reads take
// about 3.5 seconds at 8, and 2 seconds all at once.
const sideBySide = atMost(8);

/** What a `gh` command prints, for reads that can run side by side. They share one limit, and the
 *  rest wait. `call` names the read where it fails. */
export async function ghAsync(
  args: string[],
  where: Where = {},
  call = `gh ${args.slice(0, 2).join(" ")}`,
): Promise<string> {
  try {
    const { stdout } = await sideBySide(() =>
      promisify(execFile)("gh", args, { cwd: where.cwd, encoding: "utf8", maxBuffer: MAX_BUFFER }),
    );
    return stdout;
  } catch (error) {
    throw said(call, error);
  }
}

/** One answer of the REST API, read beside others. */
export async function getAsync(path: string, where: Where = {}): Promise<unknown> {
  const full = filled(path, where);
  return JSON.parse(await ghAsync(["api", full], where, `GET ${full}`));
}

/** `pages`, read beside others. */
export async function pagesAsync<T>(
  path: string,
  read: Reader<T>,
  where: Where = {},
  each = ".[]",
): Promise<T[]> {
  const full = filled(path, where);
  return parsed(await ghAsync(listing(full, each), where, `GET ${full}`), read, full);
}

const RAW = object(
  {
    number,
    title: text,
    state: text,
    merged_at: orNull(text),
    html_url: text,
    head: object({ sha: text, ref: text }),
  },
  {
    mergeable_state: text,
    auto_merge: anything,
    draft: flag,
    labels: listOf(object({ name: text })),
  },
);
type Raw = Read<typeof RAW>;
export const PULLS: Reader<Raw[]> = listOf(RAW);

/** A pull request as the rest of craftz reads it, in the words `gh pr view --json` used. */
export type Pull = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  url: string;
  headRefOid: string;
  headRefName: string;
  mergeStateStatus: string;
  mergedAt?: string;
  labels: string[];
  autoMerge: boolean;
  draft: boolean;
};

export const pullOf = (raw: Raw): Pull => ({
  number: raw.number,
  title: raw.title,
  state: raw.merged_at ? "MERGED" : raw.state === "open" ? "OPEN" : "CLOSED",
  url: raw.html_url,
  headRefOid: raw.head.sha,
  headRefName: raw.head.ref,
  mergeStateStatus: (raw.mergeable_state ?? "unknown").toUpperCase(),
  labels: (raw.labels ?? []).map((label) => label.name),
  autoMerge: Boolean(raw.auto_merge),
  draft: Boolean(raw.draft),
  ...(raw.merged_at ? { mergedAt: raw.merged_at } : {}),
});

/** The newest pull request from a branch, whatever its state, or none. */
export function pullFrom(branch: string, where: Where = {}): Pull | undefined {
  const repo = where.repo ?? repoIn(where.cwd);
  const [newest] = pages(
    `repos/{repo}/pulls?state=all&head=${encodeURIComponent(`${repo.split("/")[0]}:${branch}`)}`,
    RAW,
    { ...where, repo },
  );
  return newest && pullOf(newest);
}

/** Every open pull request. */
export const openPulls = (): Pull[] => pages("repos/{repo}/pulls?state=open", RAW).map(pullOf);

/** A pull request by number, with `mergeStateStatus` as GitHub has worked it out by now. */
export const pullNumber = (number: number): Pull =>
  pullOf(RAW(api("GET", `repos/{repo}/pulls/${number}`), `pull request ${number}`));

/** `pullNumber`, asked again for a few seconds while GitHub is still working out its merge state. */
export function settledPull(number: number): Pull {
  let now = pullNumber(number);
  for (let tries = 0; tries < 5 && now.mergeStateStatus === "UNKNOWN"; tries++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    now = pullNumber(number);
  }
  return now;
}

/** Puts a label on a pull request. Putting one that's there changes nothing. */
export function addLabel(number: number, label: string, where: Where = {}): void {
  api("POST", `repos/{repo}/issues/${number}/labels`, { labels: [label] }, where);
}

/** Opens a pull request into `main` from a pushed branch, with its label. */
export function createPull(
  branch: string,
  title: string,
  body: string,
  label?: string,
  where: Where = {},
): Pull {
  const answer = api(
    "POST",
    "repos/{repo}/pulls",
    { title, head: branch, base: "main", body },
    where,
  );
  const made = pullOf(RAW(answer, "the new pull request"));
  if (label) addLabel(made.number, label, where);
  return made;
}

/** Sets a pull request's description. */
export function describePull(number: number, body: string, where: Where = {}): void {
  api("PATCH", `repos/{repo}/pulls/${number}`, { body }, where);
}

/** Turns on auto-merge, by the cloud's route if there is one and by GraphQL if not. */
export function autoMerge(number: number, where: Where = {}): void {
  try {
    api("PUT", `repos/{repo}/pulls/${number}/ccr/auto_merge`, { merge_method: "squash" }, where);
  } catch (error) {
    if (!String(error).includes("HTTP 404")) throw error;
    // A 404 is also GitHub's answer to a pull request that isn't there, or isn't ours to see.
    // Only a pull request that reads fine means the route itself is missing.
    api("GET", `repos/{repo}/pulls/${number}`, undefined, where);
    const repo = where.repo ? ["--repo", where.repo] : [];
    try {
      execFileSync("gh", ["pr", "merge", String(number), "--auto", "--squash", ...repo], {
        cwd: where.cwd,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (refused) {
      // With no required check, as outside a package, a pull request can be ready the moment it
      // opens, and GitHub won't wait to merge one that's ready. The wait merges it instead.
      if (!String(refused).includes("is in clean status")) throw refused;
    }
  }
}

export const updateBranch = (number: number): void => {
  api("PUT", `repos/{repo}/pulls/${number}/update-branch`);
};

export const squashMerge = (number: number): void => {
  api("PUT", `repos/{repo}/pulls/${number}/merge`, { merge_method: "squash" });
};

/** Starts a workflow run again, as `gh run rerun` does. */
export const rerun = (id: number): void => {
  api("POST", `repos/{repo}/actions/runs/${id}/rerun`);
};

/** A check run on a commit, in the words the status rollup used. `run` is the workflow run of a
 *  check that couldn't start, which is all there is of one. */
const CHECK = object(
  {},
  { name: text, conclusion: text, startedAt: text, completedAt: text, run: number },
);
export type Check = Read<typeof CHECK>;
export const CHECKS: Reader<Check[]> = listOf(CHECK);

const FAILED = ["FAILURE", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"];

/** A workflow run as the Actions API lists it. */
export type WorkflowRun = Read<typeof WORKFLOW_RUN>;
const WORKFLOW_RUN = object({
  id: number,
  name: text,
  conclusion: orNull(text),
  created_at: text,
});
const CHECK_RUN = object({
  name: text,
  conclusion: orNull(text),
  started_at: orNull(text),
  completed_at: orNull(text),
});
const STATUS = object({ context: text, state: text, created_at: text });

/** @prose
 * # A workflow that couldn't start
 *
 * A run GitHub Actions couldn't start counts as a failed check, named for its workflow, with the
 * run that `gh run rerun` takes. A run counts by its latest attempt, so one that a rerun started
 * is no longer a failure.
 *
 * Such a run, as in an outage, ends at once with no job, so it reports no check. A pull request
 * then waits for a required check that never comes. Reading the checks alone, `gone` said only
 * that it hadn't merged yet.
 */
export const stalledIn = (runs: WorkflowRun[]): Check[] =>
  runs
    .filter((run) => run.conclusion === "startup_failure")
    .map((run) => ({
      name: run.name,
      conclusion: "STARTUP_FAILURE",
      startedAt: run.created_at,
      run: run.id,
    }));

/** The first check that failed, each check counted by its latest run, since a new run, like one a
 *  label starts, cancels the old one. */
export function failedCheck(checks: Check[]): Check | undefined {
  const latest = new Map<string, Check>();
  for (const check of checks) {
    const seen = latest.get(check.name ?? "");
    if ((check.startedAt ?? "") >= (seen?.startedAt ?? "")) latest.set(check.name ?? "", check);
  }
  return [...latest.values()].find((check) => FAILED.includes(check.conclusion ?? ""));
}

/** The check runs on a commit, the commit statuses an outside CI sets, and the workflow runs that
 *  couldn't start, as one list. */
export function checksOn(sha: string): Check[] {
  const stalled = stalledIn(
    pages(
      `repos/{repo}/actions/runs?head_sha=${sha}&per_page=100`,
      WORKFLOW_RUN,
      {},
      ".workflow_runs[]",
    ),
  );
  const runs = pages(
    `repos/{repo}/commits/${sha}/check-runs?per_page=100`,
    CHECK_RUN,
    {},
    ".check_runs[]",
  );
  const statuses = pages(`repos/{repo}/commits/${sha}/statuses?per_page=100`, STATUS);
  const states: Record<string, string> = {
    success: "SUCCESS",
    failure: "FAILURE",
    error: "FAILURE",
  };
  return [
    ...runs.map((run) => ({
      name: run.name,
      ...(run.conclusion ? { conclusion: run.conclusion.toUpperCase() } : {}),
      ...(run.started_at ? { startedAt: run.started_at } : {}),
      ...(run.completed_at ? { completedAt: run.completed_at } : {}),
    })),
    // A status is listed newest first, and a context counts by its latest.
    ...statuses.map((status) => ({
      name: status.context,
      ...(states[status.state] ? { conclusion: states[status.state] } : {}),
      // A status is posted once it's decided, so it starts and ends when it's posted.
      startedAt: status.created_at,
      ...(states[status.state] ? { completedAt: status.created_at } : {}),
    })),
    ...stalled,
  ];
}
