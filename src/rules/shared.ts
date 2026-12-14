/** @prose
 * # What the rule groups share
 *
 * The helpers more than one group of [the rules](../rules.ts) writes with: reading and writing
 * `package.json`, pinning a version, editing a file only when the edit changes it, and the files
 * craftz owns word for word. A helper only one group uses stays in that group's module.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Pkg, here, read, readJson, readPkg, versionsIn } from "../reference.ts";
import type { Finding, Repo } from "../survey.ts";
import type { Rule } from "../rules.ts";

export const drifted = (drift: string[]): Finding => ({ drift });

// What GitHub couldn't answer. Its rate limit isn't drift: the check says it wasn't made.
export function unread(error: Error): Finding {
  if (error.name === "RateLimit") return { drift: [], unchecked: error.message };
  return drifted([`GitHub couldn't be read: ${error.message}`]);
}

// A JSON file is written only when its value changes, so one the formatter laid out stays as it
// is, and a second fix changes nothing.
export function writeJson(path: string, value: unknown): void {
  const text = JSON.stringify(value, null, 2);
  try {
    if (JSON.stringify(JSON.parse(readFileSync(path, "utf8")), null, 2) === text) return;
  } catch {
    // A file that's missing or isn't JSON is written whole.
  }
  writeFileSync(path, `${text}\n`);
}
export const writePkg = (dir: string, pkg: Pkg): void => writeJson(join(dir, "package.json"), pkg);

// Sets a dependency to the rules' version, in whichever list the repository has it.
export function pin(dir: string, std: string, name: string): void {
  const want = versionsIn(std)[name];
  const pkg = readPkg(dir);
  if (!want) return;
  for (const field of ["dependencies", "devDependencies"] as const) {
    const deps = pkg[field];
    if (deps?.[name]) deps[name] = want;
  }
  writePkg(dir, pkg);
}

// Writes a file's edit, where the file exists and the edit changes it.
export function editFile(file: string, edit: (text: string) => string): void {
  if (!existsSync(file)) return;
  const text = readFileSync(file, "utf8");
  const edited = edit(text);
  if (edited !== text) writeFileSync(file, edited);
}

export type Json = Record<string, unknown>;
export const recommended = (json: Json): string[] =>
  Array.isArray(json.recommendations) ? (json.recommendations as string[]) : [];

/** @prose
 * # Files craftz owns
 *
 * CI, pnpm's settings and the editor's are the same in every repository, so each is the
 * reference's, word for word, and the fix writes it whole. What a repository adds goes
 * elsewhere, a step in `verify` and a setting in its own config, so no fix edits one by its lines.
 *
 * One follows from the repository's axes. A repository that depends on Svelte adds its editor
 * settings, from [svelte/](../../reference/svelte/README.md), whether it deploys an app or a
 * static site. The editor's files are compared as JSON, since `vp fmt` lays them out.
 */
export type Axes = { svelte: boolean };

export const axesOf = (repo: Repo): Axes => ({ svelte: !!repo.deps["svelte"] });

export function axesIn(dir: string): Axes {
  const pkg = readPkg(dir);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  return { svelte: !!deps["svelte"] };
}

/** The tsconfig `svelte-check` reads, which only a SvelteKit repository has. */
export const SVELTE_TSCONFIG = "tsconfig.svelte.json";

// A file craftz owns, as the reference in `std` writes it for a repository with these axes.
export function owned(file: string, axes: Axes, std: string): string {
  if (RELEASE_FILES.includes(file)) return read(join(std, "package", file));
  if (file === SVELTE_TSCONFIG) return read(join(std, "svelte", file));
  const text = read(join(std, file));
  if (!EDITOR.includes(file) || !axes.svelte) return text;
  const ours = JSON.parse(text) as Json;
  const adds = readJson(join(std, "svelte", file)) as Json;
  const merged = file.endsWith("extensions.json")
    ? { recommendations: [...recommended(ours), ...recommended(adds)] }
    : { ...ours, ...adds };
  return `${JSON.stringify(merged, null, 2)}\n`;
}

/** @prose
 * # A dependency pnpm leaves alone
 *
 * A repository's library can ship a release its tooling can't use, and `pnpm update` takes it
 * all the same. So the repository names it under `update.ignoreDeps` in `pnpm-workspace.yaml`,
 * with the reason in the comment above it. pnpm reads that list for `update` and `outdated` alike.
 *
 * pnpm 12.28 renamed the block from `updateConfig.ignoreDependencies`, and pnpm 13 won't read the
 * old name. So a block under it differs from the reference, and the fix renames it in place.
 *
 * That block is the one part of the file that is the repository's own, and it comes last. So the
 * comparison with the reference leaves it out, and a fix that writes the file whole puts it back
 * as it was.
 *
 * The block has one shape, a list of names each under its reason, so it's read line by line and
 * not with a YAML parser, which would be most of the package. A line that isn't in that shape is
 * reported by `tools-ignored`, never guessed at.
 */
export type Held = { name: string; reason: string };

// Where the repository's own block starts, and the file before it.
const split = (text: string): [before: string, block: string] => {
  const start = /^(update|updateConfig):[ \t]*$/m.exec(text)?.index ?? text.length;
  return [text.slice(0, start), text.slice(start)];
};

const LIST = "  ignoreDeps:";
const OLD = ["updateConfig:", "  ignoreDependencies:"];

// The block with pnpm's names before 12.28 renamed to the ones it reads now.
const renamed = (block: string): string => {
  const [head = "", list = "", ...rest] = block.split("\n");
  return head.trim() === OLD[0] && list === OLD[1] ? ["update:", LIST, ...rest].join("\n") : block;
};

export function heldIn(text: string): { held: Held[]; odd: string[] } {
  const held: Held[] = [];
  const odd: string[] = [];
  const block = split(text)[1];
  if (!block) return { held, odd };
  const body = block
    .split("\n")
    .slice(1)
    .filter((line) => line.trim() !== "");
  if (body[0] !== LIST && body[0] !== OLD[1]) {
    return { held, odd: [body[0]?.trim() || "update has nothing under it"] };
  }
  let reason: string[] = [];
  for (const line of body.slice(1)) {
    const comment = /^ {4}# ?(.*)$/.exec(line);
    const item = /^ {4}- ("?)([^"\s#]+)\1\s*$/.exec(line);
    if (comment) reason.push(comment[1]!.trim());
    else if (item) {
      held.push({ name: item[2]!, reason: reason.join(" ") });
      reason = [];
    } else odd.push(line.trim());
  }
  if (reason.length) odd.push("a reason with no dependency under it");
  return { held, odd };
}

// The reference's file with the block the repository's file has, as it was written.
const withHolds = (want: string, have: string): string => {
  const block = renamed(split(have)[1]);
  return block ? `${want.trimEnd()}\n\n${block.trimEnd()}\n` : want;
};

// The browser workflow's `on:` block is the repository's, as `ignoreDeps` is in pnpm's
// file. It's the lines from `on:` to the next top-level line.
const TRIGGER = /^on:[ \t]*\n(?:(?:[ \t]+.*)?\n)*/m;

// The reference's workflow with the `on:` block the repository's file has.
const withTrigger = (want: string, have: string): string => {
  const block = TRIGGER.exec(have)?.[0];
  return block ? want.replace(TRIGGER, () => block) : want;
};

// Both workflows without `on:` have to match word for word, and the repository's `on:` keeps
// `workflow_dispatch`, so a run by hand is always there.
const sameWorkflow = (have: string, want: string): boolean =>
  /^ {2}workflow_dispatch:/m.test(TRIGGER.exec(have)?.[0] ?? "") &&
  have.replace(TRIGGER, "") === want.replace(TRIGGER, "");

export function same(file: string, have: string, want: string): boolean {
  if (file === BROWSER) return sameWorkflow(have, want);
  if (file === WORKSPACE) {
    const [before, block] = split(have);
    return before.trimEnd() === split(want)[0].trimEnd() && renamed(block) === block;
  }
  if (!file.endsWith(".json")) return have === want;
  try {
    return JSON.stringify(JSON.parse(have)) === JSON.stringify(JSON.parse(want));
  } catch {
    return false;
  }
}

// A rule that each of `files` is craftz's, where `applies` says the repository has them.
export function owns(
  id: string,
  files: string[],
  applies: (pkg: Pkg) => boolean = () => true,
): Rule {
  return {
    id,
    check: (repo) => {
      if (!applies(repo.pkg)) return undefined;
      const axes = axesOf(repo);
      return drifted(
        files.flatMap((file) => {
          const have = repo.files[file];
          if (!have) return [`no ${file}`];
          return same(file, have, owned(file, axes, here)) ? [] : [`${file} differs from craftz's`];
        }),
      );
    },
    fix: {
      in: "files",
      apply: (dir, std) => {
        if (!applies(readPkg(dir))) return;
        const axes = axesIn(dir);
        for (const file of files) {
          const path = join(dir, file);
          const made = owned(file, axes, std);
          const have = existsSync(path) ? read(path) : undefined;
          if (have !== undefined && same(file, have, made)) continue;
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(
            path,
            !have
              ? made
              : file === WORKSPACE
                ? withHolds(made, have)
                : file === BROWSER
                  ? withTrigger(made, have)
                  : made,
          );
        }
      },
    },
  };
}

export const WORKSPACE = "pnpm-workspace.yaml";
export const CI = ".github/workflows/ci.yml";
export const BROWSER = ".github/workflows/browser.yml";

/** Claude Code's settings and the two hooks they run, the same in every repository. */
export const CLAUDE = [
  ".claude/settings.json",
  ".claude/hooks/session-start.sh",
  ".claude/hooks/suggest-clear.sh",
];

export const EDITOR = [".vscode/settings.json", ".vscode/extensions.json"];

/** @prose
 * # Releases
 *
 * A package releases the way every package does, with the files in
 * [package/](../../reference/package/README.md) copied in unchanged: the release workflow, the notes'
 * config, and the `label` workflow that checks a pull request has one.
 */
export const RELEASE_FILES = [
  ".github/workflows/release.yml",
  ".github/workflows/label.yml",
  ".github/notes.yml",
];
