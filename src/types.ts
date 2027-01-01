/** @prose
 * # The shared types
 *
 * The shapes every rule reads and returns: a repository as the checks see it, a finding, a rule
 * and its fix. They sit here, apart from the modules that run the rules, so a rule's module takes
 * them without importing what imports it.
 *
 * A type import ships nothing, but it binds its reader to the module that makes it. One taken from
 * a module above its reader closes a cycle, and code health counts the imports in one.
 */
import type { Pkg } from "./reference.ts";
import type { Worker } from "./worker.ts";
import { type Reader, anything, listOf, object, recordOf, text } from "./readers.ts";

/** What `craftz.config.ts` states. `codeHealth` is read by [health.ts](health.ts). */
export type Departures = { hold?: Record<string, string>; codeHealth?: unknown };

export type Files = Record<string, string>;

export type BranchRule = { type: string; parameters?: Record<string, unknown> };
export const BRANCH_RULES: Reader<BranchRule[]> = listOf(
  object({ type: text }, { parameters: recordOf(anything) }),
);

export type Repo = {
  pkg: Pkg;
  // What `craftz.config.ts` states, or why it can't be read.
  departures: Departures | string;
  files: Files;
  deps: Record<string, string>;
  vitePlus?: string | undefined;
  worker?: Worker | undefined;
  // Left out for a folder that isn't on GitHub yet.
  rules?: BranchRule[] | Error;
  labels?: string[] | Error;
  // The folder, where the repository is read from disk, for a check that runs a tool in it.
  dir?: string;
};

/** @prose
 * # The checks
 *
 * Each check covers one part of the rules, and they run in the order of the rules' parts, so
 * what a check prints reads like the rules.
 *
 * A check returns what the repository has, like the version it pins, and what has drifted, which is empty when
 * nothing has. It returns `undefined` when it doesn't apply, like the Cloudflare check for a
 * package with no site, or the typescript check for a repository without typescript. A check
 * that couldn't be made says why in `unchecked`, with no drift.
 */
export type Finding = {
  value?: string | undefined;
  drift: string[];
  held?: string;
  unchecked?: string;
  // The id of the rule it checks, when the rule has one.
  rule?: string;
};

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
