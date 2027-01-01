/** @prose
 * # The survey
 *
 * Checks a repository's files against the rules, from a folder, and lists the repositories that
 * follow them, for `pnpm align`.
 *
 * Each repository is compared with the files in [reference/](../reference/), so there's no second
 * copy of them to keep in step. [The rules](../docs/rules.md) say what each check means.
 */
import { join } from "node:path";
import { RENAMED, RULES, holdsOf } from "./rules.ts";
import {
  BRANCH_RULES,
  type BranchRule,
  type Files,
  type Finding,
  type Repo,
  type Rule,
} from "./types.ts";
import { githubLogin } from "./settings.ts";
import { parts, stated } from "./stated.ts";
import { OWNER, TOPIC, origin, pkgIn, read } from "./reference.ts";
import { type Worker, worker } from "./worker.ts";
import { DEPARTURES, departuresIn } from "./departures.ts";
import { type Reader, listOf, object, text } from "./readers.ts";

export { type Worker, origin, worker };

/** @prose
 * # The repositories
 *
 * Every repository of the owner's with the topic `craftz`, private ones too, other than craftz
 * itself and any that's archived. `craftz settings` adds the topic, so a repository joins when its
 * settings are written, and leaves when it's archived.
 *
 * GitHub's search lists a private repository only to a login, so it searches as `gh`, which align
 * needs anyway. The names stay in the terminal and in each repository's own pull request, so
 * craftz, which is public, never names a private one.
 */
export async function repos(): Promise<string[]> {
  const q = `topic:${TOPIC} user:${OWNER} archived:false`;
  const token = githubLogin();
  const res = await fetch(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=100`,
    { headers: token ? { authorization: `Bearer ${token}` } : {} },
  );
  if (!res.ok) throw new Error(`GitHub's search returned HTTP ${res.status}`);
  const { items } = object({ items: NAMED })(await res.json(), "GitHub's search");
  return items
    .map((it) => it.name)
    .filter((name) => name !== "craftz")
    .sort();
}

const NAMED = listOf(object({ name: text }));

const FILES = [
  "package.json",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "tsconfig.svelte.json",
  "vite.config.ts",
  "playwright.config.ts",
  ".gitignore",
  ".vscode/settings.json",
  ".vscode/extensions.json",
  ".claude/settings.json",
  ".claude/hooks/session-start.sh",
  ".claude/hooks/suggest-clear.sh",
  "cloudflare.config.ts",
  DEPARTURES,
  "wrangler.jsonc",
  "wrangler.toml",
  // Whether a static site has its own page, which Vite builds.
  "index.html",
  "AGENTS.md",
  "CLAUDE.md",
  ".github/workflows/ci.yml",
  ".github/workflows/browser.yml",
  ".github/workflows/release.yml",
  ".github/workflows/label.yml",
  ".github/notes.yml",
  // The notes' config before it moved to notes.yml, which `releases-files`' fix deletes.
  ".github/release.yml",
  ".github/dependabot.yml",
  "README.md",
  "docs/README.md",
  "docs/design.md",
  "docs/plan.md",
  "docs/development.md",
  "docs/lessons.md",
  "docs/usage.md",
  "scripts/pr.ts",
  "scripts/gone.ts",
];

function fromDisk(dir: string): Files {
  return Object.fromEntries(FILES.map((file) => [file, read(join(dir, file))]));
}

/** @prose
 * # Branch rules
 *
 * GitHub shows a public repository's branch rules to anyone, so `craftz settings` reads them
 * without a login, and `github-rules` compares them with [.github/ruleset.json](../reference/.github/ruleset.json). A
 * `GITHUB_TOKEN`, when set, only raises the rate limit.
 */
/** @prose
 * # GitHub's rate limit
 *
 * Without a login, GitHub answers 60 requests an hour, so a handful of runs can use them up.
 * That's not drift. The check says it wasn't made, and doesn't fail.
 */
class RateLimit extends Error {
  override name = "RateLimit";
}

async function github<T>(path: string, read: Reader<T>): Promise<T | Error> {
  try {
    const token = githubLogin();
    const res = await fetch(`https://api.github.com/repos/${OWNER}/${path}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if ([403, 429].includes(res.status) && res.headers.get("x-ratelimit-remaining") === "0") {
      return new RateLimit("GitHub's rate limit was reached");
    }
    if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`);
    return read(await res.json(), path);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

export const branchRules = (repo: string): Promise<BranchRule[] | Error> =>
  github(`${repo}/rules/branches/main`, BRANCH_RULES);

/** @prose
 * # Labels
 *
 * A repository's labels, for `releases-labels`. GitHub shows a public repository's labels to
 * anyone, and a private one's to its owner.
 */
export async function repoLabels(repo: string): Promise<string[] | Error> {
  const found = await github(`${repo}/labels?per_page=100`, NAMED);
  return found instanceof Error ? found : found.map((label) => label.name);
}

/** @prose
 * # Holds
 *
 * A repository holds a rule a tool keeps it from, in `hold` in its `craftz.config.ts`, with
 * the reason, which says when to look again. A held rule that drifts is a warning, printed with
 * its reason, and doesn't fail `craftz check`.
 *
 * A hold is for what a tool can't do, never for a choice, so only a `holdable` rule can be held.
 * A hold on any other rule is an error, and so is one on a rule with no drift left, so a hold
 * can't outlive its reason.
 */
function holding(it: Repo): Finding[] {
  const holds = holdsOf(it.departures);
  const all = checks();
  const findings = all.flatMap((check) => {
    const finding = check.run(it);
    const reason = holds[check.name];
    if (!reason) return finding ?? [];
    if (!check.holdable) {
      return { rule: check.name, drift: ["is held, but it isn't a rule a tool can block"] };
    }
    if (!finding?.drift.length) {
      return {
        ...finding,
        rule: check.name,
        drift: ["is held, but nothing has drifted: drop the hold"],
      };
    }
    return { ...finding, held: reason };
  });
  const unknown = Object.keys(holds).filter((id) => !all.some((c) => c.name === id));
  return [
    ...findings,
    ...unknown.map((id) => ({ drift: [`${id} is held, but no rule has that id`] })),
    ...(typeof it.departures === "string" ? [{ drift: [it.departures] }] : []),
    ...Object.keys(typeof it.departures === "string" ? {} : (it.departures.hold ?? {}))
      .filter((id) => id in RENAMED)
      .map((id) => ({
        drift: [`${id} is held under its old id: \`craftz fix\` renames it to ${RENAMED[id]}`],
      })),
  ];
}

export type Check = {
  name: string;
  // The part of the rules it's in, which orders the checks.
  group: string;
  holdable: boolean;
  run: (repo: Repo) => Finding | undefined;
};

/** @prose
 * # Rules with an id
 *
 * A rule with an id is stated in the rules and checked in [rules.ts](rules.ts). Its check here
 * is named by its id, and grouped under the part the rules state it in.
 */
function fromRule(rule: Rule): Check {
  const statement = stated().find((s) => s.id === rule.id);
  return {
    name: rule.id,
    group: statement?.part ?? "",
    holdable: rule.holdable ?? false,
    run: (repo) => {
      const finding = rule.check(repo);
      return finding && { ...finding, rule: rule.id };
    },
  };
}

let built: Check[] | undefined;

/** Every rule, in the order of the rules' parts, and within a part in the order rules.ts lists
 *  it. */
export function checks(): Check[] {
  if (built) return built;
  const order = parts();
  built = RULES.map(fromRule).toSorted((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  return built;
}

function repoOf(files: Files): Repo {
  const pkg = pkgIn(files["package.json"] ?? "");
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const departures = departuresIn(files[DEPARTURES]);
  return { pkg, departures, files, deps, vitePlus: deps["vite-plus"], worker: worker(files) };
}

/** @prose
 * # A folder
 *
 * Checks a folder from disk, which is how `craftz check` reads a repository, in its own CI or on
 * a laptop. Branch rules and labels aren't read, since they're settings, which `craftz settings`
 * reads and writes. The holds are the folder's own, in its `craftz.config.ts`.
 */
export async function checkFolder(
  dir: string,
): Promise<{ findings: Finding[]; worker: Worker | undefined }> {
  const it = { ...repoOf(fromDisk(dir)), dir };
  return { findings: holding(it), worker: it.worker };
}
