/** @prose
 * # The rules
 *
 * Each rule in [the rules](../docs/rules.md) that has an id, like `scripts-verify`. The doc
 * states it, as a list item that opens with its id, and says why. Here is only what the words
 * can't do: the check that finds where a repository has drifted from it, and the fix, where one
 * can be automated.
 *
 * It's how markz's grammar names its side rules, and [rules.test.ts](../tests/rules.test.ts)
 * holds the two to the same ids, so a rule can't be stated without a check, or checked without
 * being stated.
 *
 * A check returns `undefined` when its rule doesn't apply, like `scripts-preview` for a package. A
 * fix in `files` edits a clone to match [the reference](../reference/), and `pnpm align` puts it in
 * the repository's pull request. It changes nothing in a clone already in line, so it's safe to run
 * on every one. A fix in `github` is written directly, since there's no file to review. A rule with
 * no fix is fixed by hand, as the rules say.
 *
 * The table is split by the part of the rules each id starts with, one module for each in
 * [rules/](rules/), and this module joins them in the doc's order. What more than one of them
 * writes with is in [rules/shared.ts](rules/shared.ts).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { type Departures, departuresAt, moveDepartures, setDepartures } from "./departures.ts";
import type { Pkg } from "./reference.ts";
import { CLOUDFLARE_RULES } from "./rules/cloudflare.ts";
import { AGENTS_RULES, DOCS_RULES } from "./rules/docs.ts";
import { GITHUB_RULES } from "./rules/github.ts";
import { RELEASES_RULES } from "./rules/releases.ts";
import { SCRIPT_RULES } from "./rules/scripts.ts";
import { TOOLCHAIN_RULES, VERSION_RULES } from "./rules/tools.ts";
import type { Finding, Repo } from "./survey.ts";

export { type Shape, listed, shipping } from "./rules/docs.ts";
export { betas } from "./rules/tools.ts";

export type Fix =
  | { in: "files"; apply: (dir: string, std: string) => void }
  | { in: "github"; apply: (repo: string, pkg: Pkg) => void };

/** @prose
 * # A rule
 *
 * A rule a tool can keep a repository from, like a tool's version or the deploy, is `holdable`.
 * A repository can hold only those, as the rules' [Holds](../docs/rules.md#holds) say.
 */
export type Rule = {
  id: string;
  check: (repo: Repo) => Finding | undefined;
  fix?: Fix;
  holdable?: boolean;
};

/** @prose
 * # Renamed ids
 *
 * A hold written under a rule's old id still holds that rule. Without this, a release that
 * renamed an id would drop the hold silently, and the fix would move what the hold kept back.
 * `check` names an old id as drift, and `fixFiles` writes the current one in.
 */
export const RENAMED: Record<string, string> = {
  "toolchain-types": "tools-tsconfig",
  ...Object.fromEntries(
    [
      "cf",
      "markz",
      "node",
      "playwright",
      "pnpm",
      "prose",
      "publint",
      "types-node",
      "typescript",
      "vite-plus",
      "wrangler",
    ].map((name) => [`versions-${name}`, `tools-${name}`]),
  ),
};

/** A repository's holds, each under its rule's current id, and none where its departures can't
 *  be read. */
export const holdsOf = (departures: Departures | string): Record<string, string> =>
  typeof departures === "string"
    ? {}
    : Object.fromEntries(
        Object.entries(departures.hold ?? {}).map(([id, reason]) => [RENAMED[id] ?? id, reason]),
      );

export const RULES: Rule[] = [
  ...VERSION_RULES,
  ...TOOLCHAIN_RULES,
  ...SCRIPT_RULES,
  ...CLOUDFLARE_RULES,
  ...GITHUB_RULES,
  ...AGENTS_RULES,
  ...DOCS_RULES,
  ...RELEASES_RULES,
];

// What's built or installed isn't the repository's, so the fixes never write there.
const SKIP = new Set([".git", "node_modules", "dist"]);

function snapshot(dir: string, top = dir, found = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) snapshot(path, top, found);
    } else if (entry.isFile()) found.set(relative(top, path), readFileSync(path, "utf8"));
  }
  return found;
}

/** @prose
 * # Fixing the files
 *
 * Every fix in the files is applied, but the held ones, for `craftz fix`, `pnpm align` and `pnpm
 * new`. Each fix writes what the rules want, whatever was there, so a second run changes nothing.
 *
 * It answers the files it changed, added or removed, sorted, from the folder as it was before and
 * after. That's what changed, whichever fix did it, and it's empty when nothing did.
 */
export function fixFiles(dir: string, std: string): string[] {
  const before = snapshot(dir);
  moveDepartures(dir);
  const departures = departuresAt(dir);
  const held = holdsOf(departures);
  const old = typeof departures === "string" ? [] : Object.keys(departures.hold ?? {});
  const renamed = old.filter((id) => id in RENAMED);
  if (renamed.length) setDepartures(dir, { hold: held }, renamed);
  for (const rule of RULES)
    if (rule.fix?.in === "files" && !held[rule.id]) rule.fix.apply(dir, std);
  const after = snapshot(dir);
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((file) => before.get(file) !== after.get(file))
    .toSorted();
}
