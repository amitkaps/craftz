/** @prose
 * # Settings
 *
 * What the rules set outside the repositories, where no file in one can hold it: each
 * repository's merge settings, branch rules and labels on GitHub, and each Worker's build settings
 * on Cloudflare. [apply.ts](apply.ts) reads and writes them for `craftz settings`, `align` and
 * `new --push`. Both go through the logins `gh` and `cf` already have, so there's no token to keep.
 *
 * A login that isn't there isn't drift. Each side says what it couldn't do, once, and the rest
 * goes on.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OWNER, type Pkg, TOPIC, VERSIONS, ciOnLaptop, gh, here, nodeMajor } from "./reference.ts";
import type { BranchRule } from "./types.ts";
import type { Worker } from "./worker.ts";

const json = (file: string): unknown => JSON.parse(readFileSync(join(here, file), "utf8"));

/** @prose
 * # GitHub
 *
 * `gh`'s login is used for both reading and writing. Reading the merge settings needs it, since
 * GitHub shows them only to the owner, and the survey's other GitHub reads use its token for the
 * higher rate limit. Without a login, GitHub answers 60 requests an hour.
 */
export function githubLogin(): string | undefined {
  if (process.env["GITHUB_TOKEN"]) return process.env["GITHUB_TOKEN"];
  try {
    const token = execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (token) process.env["GITHUB_TOKEN"] = token;
    return token || undefined;
  } catch {
    return undefined;
  }
}

const merging = json(".github/settings.json") as Record<string, unknown>;
/** A release-notes label, as [.github/labels.json](../reference/.github/labels.json) states it. */
export type Label = { name: string; color: string; description: string };
export const LABELS = json(".github/labels.json") as Label[];

/** The merge settings, compared with [.github/settings.json](../reference/.github/settings.json), and the topic. */
export function mergeDrift(repo: string): string[] {
  const found = JSON.parse(gh("api", `repos/${OWNER}/${repo}`)) as Record<string, unknown>;
  const topics = (found["topics"] as string[] | undefined) ?? [];
  return [
    ...Object.entries(merging)
      .filter(([key, want]) => found[key] !== want)
      .map(([key, want]) => `GitHub ${key} is ${String(found[key])}, not ${String(want)}`),
    ...(topics.includes(TOPIC) ? [] : [`GitHub topics leave out ${TOPIC}`]),
  ];
}

/** @prose
 * # Writing GitHub's settings
 *
 * The merge settings come from [.github/settings.json](../reference/.github/settings.json): squash only,
 * branches deleted after merging, and auto-merge on. The topic `craftz` is added, which is how
 * the sweeps find the repository ([The repositories](survey.ts)).
 *
 * The branch rules and the labels are the fixes of `github-rules` and `releases-labels`,
 * in [rules.ts](rules.ts), written by `writeRuleset` and `writeLabels` below.
 */
export function writeGitHub(repo: string): void {
  gh(
    "api",
    "--method",
    "PATCH",
    `repos/${OWNER}/${repo}`,
    "--input",
    join(here, ".github", "settings.json"),
  );
  gh("repo", "edit", `${OWNER}/${repo}`, "--add-topic", TOPIC);
}

/** @prose
 * # Writing the labels
 *
 * The labels a package's release notes are grouped by, from
 * [.github/labels.json](../reference/.github/labels.json). Each is created, or updated when it exists.
 * Any other label is deleted, like the ones GitHub adds to a new repository, since no notes read
 * it. Only a package's labels are written. Any other repository's are its own, as
 * [`releases-labels`](../docs/rules.md#releases-labels) says.
 *
 * A label that was renamed, like `improved` to `changed`, is renamed on GitHub rather than written
 * again beside the old one, so the pull requests that carry it keep it under its new name.
 */
const RENAMED_LABELS: Record<string, string> = { improved: "changed" };

export function writeLabels(repo: string, wanted: readonly Label[]): void {
  const repoFlag = ["-R", `${OWNER}/${repo}`];
  const found = new Set(
    (
      JSON.parse(gh("label", "list", ...repoFlag, "--json", "name", "--limit", "100")) as {
        name: string;
      }[]
    ).map((label) => label.name),
  );
  const names = new Set(wanted.map((label) => label.name));
  for (const [old, name] of Object.entries(RENAMED_LABELS)) {
    if (!names.has(name) || !found.has(old) || found.has(name)) continue;
    gh("label", "edit", old, ...repoFlag, "--name", name);
    found.delete(old);
    found.add(name);
  }
  for (const name of found) if (!names.has(name)) gh("label", "delete", name, ...repoFlag, "--yes");
  for (const { name, color, description } of wanted) {
    gh(
      "label",
      "create",
      name,
      ...repoFlag,
      "--color",
      color,
      "--description",
      description,
      "--force",
    );
  }
}

/** @prose
 * # Writing the branch rules
 *
 * A ruleset named `main`, from [.github/ruleset.json](../reference/.github/ruleset.json), created or
 * replaced, so writing twice changes nothing. Other rulesets are left alone. A package's also
 * requires `label`, the check its label workflow runs. Any other repository requires no check,
 * since its gate is the `verify` that `pnpm pr` runs before it pushes ([pr.ts](pr.ts#verified-on-the-laptop)).
 */
export function rulesetFor(pkg: Pkg): { rules: BranchRule[] } {
  const set = json(".github/ruleset.json") as { rules: BranchRule[] };
  if (ciOnLaptop(pkg)) {
    set.rules = set.rules.filter((rule) => rule.type !== "required_status_checks");
    return set;
  }
  for (const rule of set.rules) {
    const checks = rule.parameters?.["required_status_checks"] as
      | { context: string; integration_id?: number }[]
      | undefined;
    checks?.push({ ...checks[0]!, context: "label" });
  }
  return set;
}

export function writeRuleset(repo: string, pkg: Pkg): void {
  const api = `repos/${OWNER}/${repo}`;
  const sets = JSON.parse(gh("api", `${api}/rulesets`)) as { id: number; name: string }[];
  const main = sets.find((set) => set.name === "main");
  const [method, path] = main ? ["PUT", `${api}/rulesets/${main.id}`] : ["POST", `${api}/rulesets`];
  execFileSync("gh", ["api", "--method", method, path, "--input", "-"], {
    input: JSON.stringify(rulesetFor(pkg)),
    stdio: ["pipe", "pipe", "pipe"],
  });
}

/** @prose
 * # Classic branch protection
 *
 * The rules are the ruleset, so classic protection on `main` is one set of rules too many. But
 * craftz didn't create it, so `craftz settings` asks before removing it. `align` and `new --push`
 * remove it without asking, since the owner runs them on repositories the rules already own.
 * Without classic protection, GitHub answers 404.
 */
export function hasClassic(repo: string): boolean {
  try {
    gh("api", `repos/${OWNER}/${repo}/branches/main/protection`);
    return true;
  } catch {
    return false;
  }
}

/** Removes classic branch protection from `main`, which does nothing where there's none. */
export function removeClassic(repo: string): void {
  try {
    execFileSync(
      "gh",
      ["api", "--method", "DELETE", `repos/${OWNER}/${repo}/branches/main/protection`],
      { stdio: "ignore" },
    );
  } catch {
    // GitHub answers 404 where there is no classic protection, which is what this leaves.
  }
}

/** @prose
 * # Cloudflare
 *
 * `cf`'s login reads and writes the Workers. Nothing is stored, and `CLOUDFLARE_ACCOUNT_ID`, when
 * set, wins.
 *
 * `cf` won't pick an account in a script when the login has several, so the one used is the
 * account named like the GitHub owner, which is where every Worker is, or the only one. The
 * answer is the reason it can't, or nothing when it can.
 */
export function cloudflareLogin(): string | undefined {
  if (process.env["CLOUDFLARE_ACCOUNT_ID"]) return undefined;
  let accounts: { id: string; name: string }[];
  try {
    accounts = cf("accounts", "list") as { id: string; name: string }[];
  } catch {
    return "cf isn't logged in";
  }
  const account = accounts.length === 1 ? accounts[0] : accounts.find((a) => a.name === OWNER);
  if (!account) return `cf has no account named ${OWNER}, so set CLOUDFLARE_ACCOUNT_ID`;
  process.env["CLOUDFLARE_ACCOUNT_ID"] = account.id;
  return undefined;
}

/** @prose
 * # Which cf runs
 *
 * No repository installs cf, craftz included, so any cf on the PATH is used, however it got there,
 * as `gh` is. It has to be the reference's version, since its output can change between
 * versions. When it isn't, pnpm fetches that version once and keeps it in its cache.
 */
let command: [string, ...string[]] | undefined;

function cfCommand(): [string, ...string[]] {
  if (command) return command;
  const want = VERSIONS["cf"] ?? "";
  let found = "";
  try {
    found = execFileSync("cf", ["--version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // No cf on the PATH means fetching the reference's, as a different version does.
  }
  command = found === want ? ["cf"] : ["pnpm", "dlx", `cf@${want}`];
  return command;
}

export function cf(...args: string[]): unknown {
  const [bin, ...pre] = cfCommand();
  const out = execFileSync(bin, [...pre, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CF_QUIET: "1" },
  });
  return out.trim() ? JSON.parse(out) : undefined;
}

/** @prose
 * # A Worker's build settings
 *
 * The build and deploy commands live on the Worker, not in the repository, since cf's config has
 * no field for them. Every Worker has the same ones, and `NODE_VERSION` set to the Node that
 * `engines` asks for, since Cloudflare's build reads pnpm's version from the repository but not
 * Node's. Previews stay off, as CI already checks every pull request.
 */
const BUILD = {
  build_command: "pnpm run verify",
  deploy_command: "pnpm run ship",
  root_directory: "/",
  build_caching_enabled: true,
};

type Builds = {
  production_settings: Record<string, unknown> & {
    environment_variables?: Record<string, { value?: string }>;
  };
  previews_enabled?: boolean;
};

let workers: { id: string; name: string; subdomain?: { url?: string } }[] | undefined;

/** A Worker's id on Cloudflare, by name, and its `workers.dev` address. */
export function workerTag(name: string): { id: string; dev: string | undefined } | undefined {
  workers ??= cf("workers", "list") as typeof workers;
  const found = workers?.find((w) => w.name === name);
  return found && { id: found.id, dev: found.subdomain?.url };
}

const tag = (name: string): string | undefined => workerTag(name)?.id;

const UNCONNECTED = "Worker isn't connected to its repository";

// A Worker that isn't connected to its repository has no build settings, and Cloudflare says so
// with error 12040.
function buildDrift(tagId: string): string[] {
  let builds: Builds;
  try {
    builds = cf("builds", "workers", "get", tagId) as Builds;
  } catch (error) {
    if ((error as Error).message.includes("[12040]")) {
      return [UNCONNECTED];
    }
    throw error;
  }
  const settings = builds.production_settings;
  const drift: string[] = [];
  for (const [key, want] of Object.entries(BUILD)) {
    if (settings[key] !== want)
      drift.push(`Worker ${key} is ${String(settings[key])}, not ${want}`);
  }
  const node = settings.environment_variables?.["NODE_VERSION"]?.value;
  if (node !== nodeMajor) drift.push(`Worker NODE_VERSION is ${node}, not ${nodeMajor}`);
  if (builds.previews_enabled) drift.push("Worker previews are on");
  return drift;
}

export function workerDrift(name: string): string[] {
  const found = tag(name);
  return found ? buildDrift(found) : [`no Worker named ${name} on Cloudflare`];
}

/** @prose
 * # Writing a Worker's build settings
 *
 * Writes only what has drifted, so a Worker that's already right isn't touched. The commands sit
 * in one `cf builds workers edit`, with its variables and previews. A Worker that isn't connected
 * to its repository yet has no build settings, and connecting it is the one step left to the
 * dashboard.
 *
 * It answers what it left, and nothing when it wrote. Whether the write landed is for reading
 * back, which [apply.ts](apply.ts) does.
 */
export function writeWorker(name: string): string[] {
  const found = tag(name);
  if (!found) return [`left: no Worker named ${name} on Cloudflare`];
  const drift = buildDrift(found);
  if (!drift.length) return [];
  if (drift.includes(UNCONNECTED)) return [`left: ${name} isn't connected to its repository yet`];
  const node = { NODE_VERSION: { value: nodeMajor, is_secret: false } };
  cf(
    "builds",
    "workers",
    "edit",
    found,
    "--production-settings-build-command",
    BUILD.build_command,
    "--production-settings-deploy-command",
    BUILD.deploy_command,
    "--production-settings-root-directory",
    BUILD.root_directory,
    "--production-settings-build-caching-enabled",
    String(BUILD.build_caching_enabled),
    "--production-settings-environment-variables",
    JSON.stringify(node),
    "--previews-enabled",
    "false",
  );
  return [];
}

/** @prose
 * # Access
 *
 * A site is internal when an Access application covers its domain, and Access lets in only who
 * its policies name. One with no policy lets nobody in, so it's drift. Any site can be internal,
 * in a public repository or a private one, since the code's visibility and the site's are
 * separate axes.
 *
 * With no application, the site is public. That's said once, not counted as drift, so a site
 * meant to be internal doesn't go public unseen.
 *
 * Access is turned on once per account, in the Zero Trust dashboard, and until it is, the
 * lookup fails and says so. Access isn't written, since who it lets in is a choice for each site.
 */
export function accessDrift(site: Worker): { public: boolean; drift: string[] } {
  if (!site.domain)
    return { public: false, drift: [`${site.name} has no domain for Access to cover`] };
  let apps: { policies?: unknown[] }[];
  try {
    apps = cf("zero-trust", "access", "applications", "list", "--domain", site.domain) as {
      policies?: unknown[];
    }[];
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    return { public: false, drift: [`Access couldn't be read for ${site.domain}: ${reason}`] };
  }
  if (!apps.length) return { public: true, drift: [] };
  if (!apps.some((app) => app.policies?.length)) {
    return { public: false, drift: [`the Access application for ${site.domain} has no policy`] };
  }
  return { public: false, drift: [] };
}
