/** @prose
 * # Tools held by hand
 *
 * `pnpm bump` lists the shared tools it doesn't move by itself that have a newer version. They're
 * pnpm, the Node floor and each beta that [`tools-beta`](../docs/rules.md#tools-beta) names.
 * It lists them in craftz's pull request and takes one only when `--take` names it.
 *
 * Each of these is pinned by hand, because moving one moves every repository at once, and a beta's
 * tags don't say which build goes with which. A person moved them only when they happened to look,
 * and agents kept missing a pnpm or a `cf` build that had been out for a week. Listing them on
 * every bump puts them where the bump is read. `@playwright/test` is left out, since it waits for
 * the Claude Code cloud image on purpose, and a line that can never be acted on is noise.
 *
 * A release under a day old is listed too. pnpm's one-day wait applies to what a person takes, and
 * the line says what npm has. A tool that couldn't be compared is named, and never skipped quietly.
 */
import { type Pkg, isPrerelease, graduated } from "./reference.ts";
import { betas } from "./rules/tools.ts";

/** The tools `pnpm outdated` lists that `pnpm bump` never updates, since `heldTools` lists them. */
export const HELD_BY_HAND = ["node", "pnpm"];

/** The newest version of a tool, or `undefined` when it couldn't be read. `node` is the newest
 *  LTS release from nodejs.org, and any other name is npm's `latest` tag. */
export type Latest = (name: string) => Promise<string | undefined>;

const fetchJson = async (url: string): Promise<unknown> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json();
};

export const fromRegistries: Latest = async (name) => {
  try {
    if (name === "node") {
      const releases = (await fetchJson("https://nodejs.org/dist/index.json")) as {
        version: string;
        lts: string | false;
      }[];
      return releases.find((it) => it.lts)?.version.replace(/^v/, "");
    }
    return ((await fetchJson(`https://registry.npmjs.org/${name}/latest`)) as { version: string })
      .version;
  } catch {
    return undefined;
  }
};

const numbers = (version: string): number[] =>
  version
    .replace(/^[^\d]*/, "")
    .split(/[.-]/)
    .map(Number);

/** Whether `a` is a later version than `b`, comparing their numbers in order. A tag's number
 *  counts too, so `1.0.0-beta.28` is later than `1.0.0-beta.21`. */
export const later = (a: string, b: string): boolean => {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const [p = 0, q = 0] = [x[i], y[i]];
    if (Number.isNaN(p) || Number.isNaN(q)) continue;
    if (p !== q) return p > q;
  }
  return false;
};

/** A held tool with a newer version than the reference's, or one that couldn't be compared. */
export type Newer = { name: string; ours: string; newest: string };
export type Compared = Newer | { name: string; unread: string };

/** pnpm, the Node floor and each beta of the reference's `pkg`, each with a newer version or
 *  with why it couldn't be compared. One at its newest isn't there. */
export async function newerTools(pkg: Pkg, latest: Latest = fromRegistries): Promise<Compared[]> {
  const found: Compared[] = [];
  const check = async (name: string, ours: string | undefined, beta = false): Promise<void> => {
    const newest = await latest(name);
    if (ours === undefined) found.push({ name, unread: "the reference has no version" });
    else if (newest === undefined) found.push({ name, unread: "no version was read" });
    // A release of a beta is listed with the libraries' majors.
    else if (beta && graduated(ours, newest)) return;
    else if (later(newest, ours)) found.push({ name, ours, newest });
  };
  await check("pnpm", pkg.devEngines?.packageManager?.version);
  await check("node", pkg.devEngines?.runtime?.version?.replace(/^[^\d]*/, ""));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of betas()) {
    const ours = deps[name];
    if (ours === undefined || isPrerelease(ours)) await check(name, ours, true);
  }
  return found;
}

/** What `pnpm bump` lists for the reference's `pkg`, like `pnpm 12.18.0, from 12.16.1`, and each
 *  tool that couldn't be compared, with why. */
export async function heldTools(pkg: Pkg, latest: Latest = fromRegistries): Promise<string[]> {
  return (await newerTools(pkg, latest)).map(heldLine);
}

/** The line `pnpm bump` lists for a tool `newerTools` found. */
export const heldLine = (it: Compared): string =>
  "unread" in it
    ? `${it.name} wasn't checked, since ${it.unread}`
    : `${it.name} ${it.newest}, from ${it.ours}`;

/** @prose
 * # Taking one
 *
 * `pnpm bump --push --take pnpm,node,cf` takes the named tools at the version the run read, and
 * writes each everywhere the reference states it. pnpm is `packageManager` and its `devEngines`
 * entry, and Node is the `devEngines` runtime and `engines.node`. A beta is its dependency. The
 * cloud setup script's own versions move too, since a test holds them to the reference's.
 *
 * Moving one by hand took five edits in four files, and the Workers' date moved only when someone
 * happened to run `fix` from source. A name with no newer version stops the run, since a take that
 * did nothing would read as done.
 */
/** The tools named in `names`, from those `newerTools` found newer. A name with no newer version,
 *  or one bump doesn't take by name, throws. */
export function chosen(found: Compared[], names: string[]): Newer[] {
  const known = [...HELD_BY_HAND, ...betas()];
  return names.map((name) => {
    if (!known.includes(name)) {
      throw new Error(`${name} isn't a tool bump takes by name. It takes ${known.join(", ")}.`);
    }
    const newer = found.find((it): it is Newer => it.name === name && !("unread" in it));
    if (!newer) throw new Error(`${name} has no newer version to take.`);
    return newer;
  });
}

/** The reference's `pkg` with each of `taken` at its newest version. */
export function taking(pkg: Pkg, taken: Newer[]): Pkg {
  const next = structuredClone(pkg);
  for (const { name, newest } of taken) {
    if (name === "pnpm") {
      next.packageManager = `pnpm@${newest}`;
      next.devEngines = {
        ...next.devEngines,
        packageManager: { ...next.devEngines?.packageManager, version: newest },
      };
    } else if (name === "node") {
      next.engines = { ...next.engines, node: `>=${newest}` };
      next.devEngines = {
        ...next.devEngines,
        runtime: { ...next.devEngines?.runtime, version: `>=${newest}` },
      };
    } else {
      const deps = next.dependencies?.[name] === undefined ? "devDependencies" : "dependencies";
      next[deps] = { ...next[deps], [name]: newest };
    }
  }
  return next;
}

/** The cloud setup script's `text` with its own Node and pnpm at the versions in `taken`. Each
 *  stands on a line of its own, as `NODE_VERSION="26.14.0"`, and one that isn't there throws. */
export function setupTaking(text: string, taken: Compared[]): string {
  const lines = text.split("\n");
  for (const it of taken) {
    if ("unread" in it || (it.name !== "node" && it.name !== "pnpm")) continue;
    const name = `${it.name.toUpperCase()}_VERSION`;
    const at = lines.findIndex((line) => line.startsWith(`${name}="`));
    if (at < 0) throw new Error(`the cloud setup script has no ${name} line.`);
    lines[at] = `${name}="${it.newest}"`;
  }
  return lines.join("\n");
}
