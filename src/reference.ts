/** @prose
 * # The reference
 *
 * The other modules read the rules from here. They're the files in [reference/](../reference/),
 * laid out as a repository has them, and their owner and topic on GitHub. Its `package.json` holds
 * the versions, engines and scripts. `root` is craftz itself, for the tools it runs. It imports nothing of
 * theirs, so any of them can import it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAsync } from "./github.ts";
import { type Reader, anything, flag, listOf, object, recordOf, text } from "./readers.ts";

export const OWNER = "amitkaps";

// The GitHub topic every repository that follows the rules carries.
export const TOPIC = "craftz";

export const CRAFTZ = "@amitkaps/craftz";
/** A version with a tag after its numbers, like `1.0.0-rc.1`. Build metadata after `+` isn't one. */
export const isPrerelease = (version: string): boolean => version.split("+")[0]!.includes("-");

/** Whether `latest` is a release of the beta `beta`: no tag, at its major or later. */
export const graduated = (beta: string, latest: string): boolean =>
  !isPrerelease(latest) && Number(latest.split(".")[0]) >= Number(beta.split(".")[0]);

export const isCraftz = (pkg: Pkg): boolean => pkg.name === CRAFTZ;

export const onSvelteKit = (pkg: Pkg): boolean =>
  Boolean(pkg.dependencies?.["@sveltejs/kit"] ?? pkg.devDependencies?.["@sveltejs/kit"]);

/** A script's steps, the commands it chains with `&&`. */
export const steps = (script: string): string[] => script.split("&&").map((it) => it.trim());

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const here = join(root, "reference");

export const read = (file: string): string => (existsSync(file) ? readFileSync(file, "utf8") : "");

/** A JSON file's value, which the caller reads. A missing or malformed file throws. */
export const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

/** A folder's `package.json`. */
export const readPkg = (dir: string): Pkg =>
  PKG(readJson(join(dir, "package.json")), "package.json");

/** Runs a command and returns its output. Its own error goes in the thrown one, not on the terminal. */
export const capture = (command: string, args: string[], cwd?: string): string =>
  execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Runs `gh` with `capture`. */
export const gh = (...args: string[]): string => capture("gh", args);

/** The repository the folder's `origin` names, when it's the owner's on GitHub. */
export function origin(dir: string): string | undefined {
  let url = "";
  try {
    url = execFileSync("git", ["-C", dir, "remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // A folder that isn't a git checkout, or has no `origin`, names no repository.
  }
  return new RegExp(`github\\.com[:/]${OWNER}/([^/]+?)(?:\\.git)?$`).exec(url)?.[1];
}

/** @prose
 * # What's on main
 *
 * A command that judges what's live reads a file as it is on `main` on GitHub, not in the clone,
 * which can be behind ([Try it on the real thing](../docs/rules.md#try-it-on-the-real-thing)). `onMain` is the one
 * way to read one.
 *
 * `status`, `release` and align all read through it, so a new command finds it here. It reads
 * through `gh`, so a private repository reads as a public one does, and a missing file throws.
 */
/** A file as it is on `main` in the owner's `repo` on GitHub: its text, and the `sha` a write to
 *  it names. */
export async function onMain(repo: string, path: string): Promise<{ text: string; sha: string }> {
  const answer = await getAsync(`repos/${OWNER}/${repo}/contents/${path}?ref=main`);
  const file = CONTENTS(answer, `${repo}'s ${path}`);
  return { text: Buffer.from(file.content, "base64").toString("utf8"), sha: file.sha };
}

const CONTENTS = object({ content: text, sha: text });

export type Pkg = {
  name?: string;
  version?: string;
  description?: string;
  private?: boolean;
  files?: string[];
  publishConfig?: { access?: string };
  packageManager?: string | undefined;
  devEngines?: {
    packageManager?: { name?: string; version?: string; onFail?: string } | undefined;
    runtime?: { version?: string; onFail?: string } | undefined;
  };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  engines?: { node?: string | undefined };
  // The rules this repository holds, each with its reason, as the rules' Holds say.
  // Where `craftz.config.ts` once was, which `tools-craftz-config`'s fix moves there.
  craftz?: { hold?: Record<string, string>; codeHealth?: unknown };
};

const NAMES = recordOf(text);
const PKG: Reader<Pkg> = object(
  {},
  {
    name: text,
    version: text,
    description: text,
    private: flag,
    files: listOf(text),
    publishConfig: object({}, { access: text }),
    packageManager: text,
    devEngines: object(
      {},
      {
        packageManager: object({}, { name: text, version: text, onFail: text }),
        runtime: object({}, { version: text, onFail: text }),
      },
    ),
    dependencies: NAMES,
    devDependencies: NAMES,
    peerDependencies: NAMES,
    scripts: NAMES,
    engines: object({}, { node: text }),
    craftz: object({}, { hold: NAMES, codeHealth: anything }),
  },
);

/** A `package.json`'s text, read. A blank one, as where the file is missing, holds nothing. */
export const pkgIn = (json: string): Pkg => PKG(JSON.parse(json || "{}"), "package.json");

/** What npm says of a release, or an installed package of itself. */
export const VERSIONED: Reader<{ version: string }> = object({ version: text });

/** Whether a repository's `ci` is the `verify` that `pnpm pr` runs on the laptop, as it is in any
 *  repository that isn't a package. */
export const ciOnLaptop = (pkg: Pkg): boolean => pkg.private === true;

export const standard = pkgIn(read(join(here, "package.json")));

export const nodeMajor = /\d+/.exec(standard.engines?.node ?? "")?.[0];

/** @prose
 * # The shared versions
 *
 * Every repository that uses one of these tools is on the version this repository names, written
 * the same way, so moving one never leaves two repositories to reconcile.
 *
 * They're in the reference's `package.json`, each at one exact version, so the version a
 * repository names is the one it installs. npm isn't read. A new release is drift only once the
 * reference moves to it, which `pnpm bump` does.
 */
export const TOOLS = [
  "@types/node",
  "@playwright/test",
  "tsrs",
  "@sveltejs/ts-content-mapper",
  "@amitkaps/prose",
  "@amitkaps/markz",
  "cf",
  "publint",
  "@amitkaps/craftz",
];

/** The versions a folder names, as this one names the rules': `pnpm align` reads its clone. */
export function versionsIn(dir: string): Record<string, string | undefined> {
  const pkg = pkgIn(read(join(dir, "package.json")));
  return {
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...craftzAt(dirname(dir)),
  };
}

/** @prose
 * # craftz's own version
 *
 * Every other repository depends on craftz at the version whose rules it follows, so the
 * reference is always inside craftz, and that version is the package's own. A release moves it,
 * and with it what `tools-craftz` asks for, so nothing has to be bumped twice.
 */
function craftzAt(dir: string): Record<string, string> {
  const pkg = pkgIn(read(join(dir, "package.json")));
  return isCraftz(pkg) && pkg.version ? { [CRAFTZ]: pkg.version } : {};
}

export const VERSIONS = versionsIn(here);
