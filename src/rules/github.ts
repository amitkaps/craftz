/** @prose
 * # The GitHub rules
 *
 * The rules under [GitHub](../../docs/rules.md#github): the `main` ruleset a repository has, the
 * CI workflow it runs, and the browser workflow of one with `test:browser`. The ruleset is read from
 * GitHub, so `pnpm align` writes it directly.
 */
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type Pkg, ciOnLaptop, readPkg } from "../reference.ts";
import { rulesetFor, writeRuleset } from "../settings.ts";
import type { Rule } from "../rules.ts";
import type { BranchRule } from "../survey.ts";
import { CI, BROWSER, drifted, owns, unread } from "./shared.ts";

// Each rule in the file has to be there, with the parameters the file sets. Other parameters,
// and rules the file doesn't name, are the repository's own, except a required check outside a
// package, which would hold every pull request open.
function rulesDrift(found: BranchRule[], pkg: Pkg): string[] {
  if (!found.length) return ["main has no branch rules"];
  const drift: string[] = [];
  if (ciOnLaptop(pkg) && found.some((rule) => rule.type === "required_status_checks")) {
    drift.push("a required status checks rule, which no check outside a package passes");
  }
  for (const want of rulesetFor(pkg).rules) {
    const name = want.type.replaceAll("_", " ");
    const have = found.find((rule) => rule.type === want.type);
    if (!have) {
      drift.push(`no ${name} rule`);
      continue;
    }
    for (const [key, value] of Object.entries(want.parameters ?? {})) {
      const got = JSON.stringify(have.parameters?.[key]);
      if (got !== JSON.stringify(value)) {
        drift.push(`${name}: ${key} is ${got}, not ${JSON.stringify(value)}`);
      }
    }
  }
  return drift;
}

// A repository that isn't a package verifies on the laptop, so it has no CI workflow.
const ciFile = owns("github-ci", [CI], (pkg) => !ciOnLaptop(pkg));

export const GITHUB_RULES: Rule[] = [
  {
    id: "github-rules",
    check: ({ rules, pkg }) => {
      if (!rules) return undefined;
      return rules instanceof Error ? unread(rules) : drifted(rulesDrift(rules, pkg));
    },
    fix: { in: "github", apply: writeRuleset },
  },
  {
    ...ciFile,
    // Versions move in the reference first, so a repository doesn't take Dependabot's.
    check: (repo) => {
      const laptop = ciOnLaptop(repo.pkg) && repo.files[CI] ? [`has a ${CI}`] : [];
      const dependabot = repo.files[".github/dependabot.yml"] ? ["has a dependabot.yml"] : [];
      return drifted([...(ciFile.check(repo)?.drift ?? []), ...laptop, ...dependabot]);
    },
    fix: {
      in: "files",
      apply: (dir, std) => {
        ciFile.fix?.apply(dir, std);
        if (ciOnLaptop(readPkg(dir)) && existsSync(join(dir, CI))) rmSync(join(dir, CI));
      },
    },
  },
  owns("github-browser", [BROWSER], (pkg) => Boolean(pkg.scripts?.["test:browser"])),
];
