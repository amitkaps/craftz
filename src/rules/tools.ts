/** @prose
 * # The tools rules
 *
 * The rules under [Tools](../../docs/rules.md#tools): the `tsconfig.json` options, the `fmt` and
 * `lint` blocks, the browsers a package or a site targets, and the version of each dependency
 * a repository has. The helpers that read and write the configs are exported, since the releases'
 * and Cloudflare's rules read the same ones.
 *
 * A repository's own libraries are its own to choose. A tool every repository shares is the
 * reference's version, and a pre-release is only one the rules name.
 */
import { join } from "node:path";
import {
  CRAFTZ,
  type Pkg,
  here,
  onSvelteKit,
  read,
  readPkg,
  versionsIn,
  VERSIONS,
  standard,
} from "../reference.ts";
import { existsSync, rmSync } from "node:fs";
import { at, exported, jsonc, literal, valueAt } from "../config.ts";
import { type Worker, workerIn } from "../worker.ts";
import { RUN_EXTERNAL, setsMappers, unlike, withValues, withoutMappers } from "../edit.ts";
import { type Config, PLAYWRIGHT, RULED, written } from "../ruled.ts";
import { BROWSERS, COMPATIBILITY_DATE } from "../pinned.ts";
import { placesIn } from "../health.ts";
import { lowered, recorded, healthDrift } from "../record.ts";
import { departuresAt, moveDepartures, setDepartures } from "../departures.ts";
import type { Rule } from "../types.ts";
import {
  EDITOR,
  type Json,
  drifted,
  editFile,
  owns,
  writeJson,
  writePkg,
  WORKSPACE,
  heldIn,
  pin,
} from "./shared.ts";
import { anything, listOf, object, recordOf, text as string } from "../readers.ts";
import { isRecord } from "../shape.ts";

/** @prose
 * # The toolchain
 *
 * A repository's `tsconfig.json` writes out the compiler options of
 * [the reference's](../../reference/tsconfig.json), and its own `include`. A SvelteKit one adds
 * [what SvelteKit needs](../../reference/svelte/tsconfig.json). It extends `$app/tsconfig`, whose
 * paths and `rootDirs` SvelteKit writes, adds the `$app/types` SvelteKit generates, and registers
 * the content mapper that reads a `.svelte` file.
 *
 * So the editor and `vp check` read the options from the file, and the types work without craftz
 * installed. It's parsed as [config.ts](../config.ts) parses a config, which takes the comments
 * and trailing commas a tsconfig allows. Each option is compared, so the check names the ones
 * that differ. The fix keeps `include` and writes the rest, so a repository's own options and
 * comments go.
 *
 * The `fmt` and `lint` blocks are read from the parsed `vite.config.ts` too, a value at a time
 * from [ruled.ts](../ruled.ts), and the fix writes each one that differs, as edit.ts does. A
 * package's `pack` is read the same way, by the releases' rules.
 */
const TYPED = object({ types: listOf(string) });
const OURS = object({ compilerOptions: TYPED })(
  JSON.parse(read(join(here, "tsconfig.json"))),
  "the reference's tsconfig.json",
).compilerOptions;
export const OPTIONS: Json = OURS;

export type Tsconfig = { compilerOptions?: Json; include?: unknown } & Json;

// What a SvelteKit repository's tsconfig adds: what it extends, the types SvelteKit generates, and
// the content mapper that reads a `.svelte` file.
const KIT = object({
  extends: string,
  compilerOptions: TYPED,
  contentMappers: listOf(recordOf(anything)),
})(JSON.parse(read(join(here, "svelte", "tsconfig.json"))), "the reference's svelte/tsconfig.json");

/** The options a repository's tsconfig writes, with SvelteKit's types in a SvelteKit one. */
const optionsFor = (kit: boolean): Json =>
  kit ? { ...OPTIONS, types: [...OURS.types, ...KIT.compilerOptions.types] } : OPTIONS;

const isTsconfig = (value: unknown): value is Tsconfig =>
  isRecord(value) && (value["compilerOptions"] === undefined || isRecord(value["compilerOptions"]));

export function tsconfigIn(text: string): Tsconfig | undefined {
  const parsed = jsonc(text);
  return isTsconfig(parsed) ? parsed : undefined;
}

/** Lowers the code-health record in `dir` to each count found, and never raises it. `pr` runs it
 *  before `verify`, so a change that makes the code healthier records it. */
export function lowerHealth(dir: string): void {
  const departures = departuresAt(dir);
  if (typeof departures === "string") return;
  const record = recorded(departures.codeHealth);
  const places = placesIn(dir);
  if (typeof record === "string" || typeof places !== "object") return;
  setDepartures(dir, { codeHealth: lowered(places, record) });
}

// What a config sets otherwise than `values`, a value at a time.
export const unruled = (vite: string, values: Config): string[] =>
  unlike(vite, values).map(([path, want]) => {
    const have = literal(at(exported(vite), path));
    const key = path.join(".");
    return have === undefined
      ? `${key} isn't ${written(want)}`
      : `${key} is ${written(have)}, not ${written(want)}`;
  });

// Writes values into the Vite config, where edit.ts can place them.
export const rule = (dir: string, values: Config): void =>
  editFile(join(dir, "vite.config.ts"), (vite) => withValues(vite, values));

// What every Worker's `cloudflare.config.ts` sets: the date cf's runtime knows, and only its domain.
export const WORKER = {
  compatibilityDate: COMPATIBILITY_DATE,
  workersDev: false,
  previewUrls: false,
};

/** @prose
 * # The browsers
 *
 * The list comes from [browsers.ts](../browsers.ts). A package runs in Node, with `platform: "node"`
 * and no `pack.target`. One that runs in browsers too packs for `"neutral"`, and targets the list
 * and the Node its `engines` asks for. A package is read as one for browsers when it packs for
 * `"neutral"` or targets a browser, so the fix keeps it there.
 *
 * On `"neutral"`, Rolldown doesn't know Node's own modules, so it warns on each `node:` import,
 * like a command's `node:fs`, and leaves it external anyway. So a package for browsers lists
 * `/^node:/` in `pack.deps.neverBundle`, and the warning goes. The fix adds it to what's there.
 * A list that holds something the parser can't read, like a variable, is left to fix by hand.
 *
 * A site Vite bundles sets the list in `build.target`, a static site or an app. The browsers in
 * it have to be the list, with any Node left out, since an app's config is its framework's.
 */
// The browsers in a target, without Node.
export const targetsIn = (target: unknown): string[] =>
  (Array.isArray(target) ? target : [target])
    .filter((it): it is string => typeof it === "string")
    .filter((it) => !it.startsWith("node"));

// What a package's `pack` sets for where it runs.
export function packFor(pkg: Pkg, vite: string): Config {
  const browser =
    valueAt(vite, ["pack", "platform"]) === "neutral" ||
    targetsIn(valueAt(vite, ["pack", "target"])).length > 0;
  if (!browser) return { platform: "node" };
  const floor = /^>=\s*([\d.]+)$/.exec(pkg.engines?.node ?? "")?.[1];
  return { platform: "neutral", target: [...BROWSERS, ...(floor ? [`node${floor}`] : [])] };
}

// Node's own modules, which a package for browsers leaves out of its bundle.
export const NODE = /^node:/;
export const NEVER = ["pack", "deps", "neverBundle"];

// Whether `pack.deps.neverBundle` holds `NODE`.
export const holdsNode = (vite: string): boolean => {
  const have = valueAt(vite, NEVER);
  return Array.isArray(have) && have.some((it) => String(it) === String(NODE));
};

// `pack.deps.neverBundle` with `NODE` added, or nothing where the list can't be read whole.
export function withNode(vite: string): unknown[] | undefined {
  const node = at(exported(vite), NEVER);
  const have = node ? literal(node) : [];
  const elements = node?.["elements"] ?? [];
  if (!Array.isArray(have) || !Array.isArray(elements)) return undefined;
  if (have.length !== elements.length) return undefined;
  const had: unknown[] = have;
  return [...had, NODE];
}

// The browsers a site Vite bundles has in `build.target`, unlike the list, or nothing.
export function siteDrift(vite: string, site?: Worker): string[] {
  // A site Vite bundles from source, unlike one that serves a folder `prose build` wrote.
  if (!site || site.directory === ".prose") return [];
  const have = targetsIn(valueAt(vite, ["build", "target"]));
  if (!have.length) return ["build.target isn't set"];
  const same = [...new Set(have)].sort().join(" ") === [...BROWSERS].sort().join(" ");
  return same ? [] : [`build.target is ${have.join(" ")}, not ${BROWSERS.join(" ")}`];
}

export const TOOLCHAIN_RULES: Rule[] = [
  {
    id: "tools-tsconfig",
    holdable: true,
    check: ({ files, pkg }) => {
      const tsconfig = files["tsconfig.json"];
      if (!tsconfig) return drifted(["no tsconfig.json"]);
      const parsed = tsconfigIn(tsconfig);
      if (!parsed) return drifted(["tsconfig.json can't be parsed"]);
      const kit = onSvelteKit(pkg);
      const allowed = ["compilerOptions", "include", ...(kit ? ["extends", "contentMappers"] : [])];
      const drift = Object.keys(parsed)
        .filter((key) => !allowed.includes(key))
        .map((key) => `tsconfig.json sets ${key}`);
      if (kit && parsed["extends"] !== KIT.extends)
        drift.push(`tsconfig.json doesn't extend ${KIT.extends}`);
      if (kit && JSON.stringify(parsed["contentMappers"]) !== JSON.stringify(KIT.contentMappers))
        drift.push("tsconfig.json doesn't register craftz's content mapper for .svelte files");
      const options = optionsFor(kit);
      const own = parsed.compilerOptions ?? {};
      for (const [key, want] of Object.entries(options)) {
        if (JSON.stringify(own[key]) !== JSON.stringify(want)) {
          drift.push(
            `compilerOptions.${key} is ${JSON.stringify(own[key])}, not ${JSON.stringify(want)}`,
          );
        }
      }
      for (const key of Object.keys(own).filter((key) => !(key in options))) {
        drift.push(`compilerOptions sets ${key}, which the rules don't`);
      }
      return drifted(drift);
    },
    fix: {
      in: "files",
      apply: (dir) => {
        const path = join(dir, "tsconfig.json");
        const text = read(path);
        // A missing or empty file starts from the rules' options, and one that can't be read is
        // left to fix by hand.
        const parsed = text.trim() ? tsconfigIn(text) : {};
        if (!parsed) return;
        const kit = onSvelteKit(readPkg(dir));
        writeJson(path, {
          ...(kit ? { extends: KIT.extends } : {}),
          compilerOptions: optionsFor(kit),
          ...(kit ? { contentMappers: KIT.contentMappers } : {}),
          ...(parsed.include ? { include: parsed.include } : {}),
        });
      },
    },
  },
  {
    id: "tools-lint",
    check: ({ files, vitePlus: own }) => {
      // Without Vite+ there's no lint block to read, and tools-vite-plus already says so.
      if (!own) return undefined;
      return drifted(unruled(files["vite.config.ts"] ?? "", { lint: RULED["lint"] }));
    },
    fix: { in: "files", apply: (dir) => rule(dir, { lint: RULED["lint"] }) },
  },
  {
    id: "tools-code-health",
    check: ({ dir, departures, vitePlus: own }) => {
      // Oxlint runs in the folder, so a repository read some other way isn't measured.
      if (!own || !dir) return undefined;
      if (typeof departures === "string") return { drift: [], unchecked: departures };
      const record = recorded(departures.codeHealth);
      if (typeof record === "string") return drifted([record]);
      const places = placesIn(dir);
      if (typeof places === "string") return drifted([places]);
      if (!places) return { drift: [], unchecked: "Vite+ isn't installed, so oxlint can't run" };
      // Each measure's counts, a band at a time, like `functionLoc 15/2/0`.
      const value = Object.entries(places)
        .map(
          ([name, bands]) =>
            `${name} ${Object.values(bands)
              .map((it) => it.length)
              .join("/")}`,
        )
        .join(", ");
      return { value, drift: healthDrift(places, record) };
    },
    fix: { in: "files", apply: lowerHealth },
  },
  {
    id: "tools-craftz-config",
    check: ({ pkg }) =>
      drifted(
        pkg.craftz === undefined ? [] : ["package.json has craftz, which goes in craftz.config.ts"],
      ),
    fix: { in: "files", apply: moveDepartures },
  },
  {
    id: "tools-fmt",
    check: ({ files, vitePlus: own }) => {
      if (!own) return undefined;
      return drifted(unruled(files["vite.config.ts"] ?? "", { fmt: RULED["fmt"] }));
    },
    fix: { in: "files", apply: (dir) => rule(dir, { fmt: RULED["fmt"] }) },
  },
  {
    id: "tools-test",
    check: ({ files, vitePlus: own }) => {
      if (!own) return undefined;
      return drifted(unruled(files["vite.config.ts"] ?? "", { test: RULED["test"] }));
    },
    fix: { in: "files", apply: (dir) => rule(dir, { test: RULED["test"] }) },
  },
  {
    id: "tools-playwright-config",
    check: ({ files }) => {
      const config = files["playwright.config.ts"];
      return config ? drifted(unruled(config, PLAYWRIGHT)) : undefined;
    },
    fix: {
      in: "files",
      apply: (dir) => {
        if (!existsSync(join(dir, "playwright.config.ts"))) return;
        editFile(join(dir, "playwright.config.ts"), (text) => withValues(text, PLAYWRIGHT));
      },
    },
  },
  {
    id: "tools-browsers",
    check: ({ pkg, files, worker: site }) => {
      const vite = files["vite.config.ts"] ?? "";
      const drift = siteDrift(vite, site);
      if (!pkg.private) {
        const pack = packFor(pkg, vite);
        drift.push(...unruled(vite, { pack }));
        if (!pack["target"] && at(exported(vite), ["pack", "target"])) {
          drift.push("pack.target is set, for a package that runs in Node");
        }
        if (pack["platform"] === "neutral" && !holdsNode(vite)) {
          drift.push(`${NEVER.join(".")} doesn't hold ${String(NODE)}`);
        }
      } else if (!site || site.directory === ".prose") return undefined;
      return { value: BROWSERS.join(" "), drift };
    },
    fix: {
      in: "files",
      apply: (dir) => {
        const pkg = readPkg(dir);
        const vite = existsSync(join(dir, "vite.config.ts"))
          ? read(join(dir, "vite.config.ts"))
          : "";
        if (!pkg.private) {
          const pack = packFor(pkg, vite);
          const never =
            pack["platform"] === "neutral" && !holdsNode(vite) ? withNode(vite) : undefined;
          rule(dir, { pack: never ? { ...pack, deps: { neverBundle: never } } : pack });
        }
        if (siteDrift(vite, workerIn(dir)).length) rule(dir, { build: { target: BROWSERS } });
      },
    },
  },
  owns("tools-editor", EDITOR),
];

/** @prose
 * # A shared version
 *
 * A tool every repository writes as this one does, checked where a repository has it.
 */
export const version = (id: string, name: string, holdable = true): Rule => ({
  id,
  holdable,
  check: ({ deps }) => {
    const value = deps[name];
    if (!value) return undefined;
    const want = VERSIONS[name];
    return { value, drift: value === want ? [] : [`${name} is ${value}, not ${want}`] };
  },
  fix: { in: "files", apply: (dir, std) => pin(dir, std, name) },
});

/** @prose
 * # A packed candidate
 *
 * `pnpm align --candidate` installs craftz from a tarball, whose version is a path and not craftz's
 * own, so it sets `CRAFTZ_PACKED` and the rule that names craftz's version reads nothing. A step
 * of a candidate that fails then fails for something else, and says so.
 */
const packed = (rule: Rule): Rule => ({
  ...rule,
  check: (context) => (process.env.CRAFTZ_PACKED ? undefined : rule.check(context)),
});

/** @prose
 * # Our own version
 *
 * A package of ours that another builds on, checked as at least the reference's, so the one
 * that builds on it can move before craftz does. Its fix raises a version that's behind and
 * leaves one that leads, since every fix runs whether its rule drifted or not.
 */
export const atLeast = (id: string, name: string): Rule => ({
  id,
  holdable: true,
  check: ({ deps }) => {
    const value = deps[name];
    if (!value) return undefined;
    const want = VERSIONS[name] ?? "";
    if (!EXACT.test(value)) return { value, drift: [`${name} is ${value}, not an exact version`] };
    return { value, drift: behind(value, want) ? [`${name} is ${value}, behind ${want}`] : [] };
  },
  fix: {
    in: "files",
    apply: (dir, std) => {
      const pkg = readPkg(dir);
      const value = pkg.devDependencies?.[name] ?? pkg.dependencies?.[name];
      const want = versionsIn(std)[name];
      if (value && want && (!EXACT.test(value) || behind(value, want))) pin(dir, std, name);
    },
  },
});
export const EXACT = /^\d+\.\d+\.\d+$/;
export const behind = (value: string, want: string) =>
  value.localeCompare(want, "en", { numeric: true }) < 0;

// A version is a pre-release when its numbers are followed by a tag, as in `1.0.0-beta.17`, behind
// a range or not.
export const PRERELEASE = /^[\^~<>=]*\d+\.\d+\.\d+-/;

export const node = standard.devEngines?.runtime;
export const vitePlus = VERSIONS["vite-plus"];

const pnpm = standard.packageManager?.replace(/^pnpm@/, "");

/** @prose
 * # TypeScript without typescript
 *
 * Vite+ type-checks with tsrs, oxc's Rust port of TypeScript 7, so no repository installs the
 * `typescript` package or one of TypeScript's own native builds. `svelte-check --tsgo` loads tsrs
 * too, at the version Vite+ pins, which the reference names and a test holds to Vite+'s.
 *
 * tsrs reads a `.svelte` file through SvelteKit's content mapper, which `tsconfig.json` registers.
 * So `svelte-check` reads each component, and `vp check` reads a `.ts` file's use of one against
 * its real props. A SvelteKit repository has both tools at the reference's version, and its scripts
 * let the lint run the mapper, as [scripts.ts](scripts.ts) says.
 *
 * A `.ts` file that imports a `.svelte` one used to find Svelte's own `declare module '*.svelte'`,
 * which takes any props. `svelte-check --tsgo` blanks that declaration in `node_modules` when it
 * first runs. So without the mapper, `vp check` passed on a fresh install and failed on each run after.
 *
 * craftz 0.40 put the mapper in `tsconfig.svelte.json`, for `svelte-check` alone. The fix deletes
 * that file, since `tsconfig.json` registers the mapper now.
 */
const COMPILERS = ["typescript", "@typescript/native", "@typescript/native-preview"];
const SVELTE_TOOLS = ["tsrs", "@sveltejs/ts-content-mapper"];
const SVELTE_TSCONFIG = "tsconfig.svelte.json";

const svelteCheck: Rule = {
  id: "tools-svelte-check",
  holdable: true,
  check: ({ pkg, deps, files }) => {
    if (!onSvelteKit(pkg)) return undefined;
    return drifted([
      ...(files[SVELTE_TSCONFIG]
        ? [`${SVELTE_TSCONFIG} is left, and tsconfig.json registers the mapper now`]
        : []),
      ...(setsMappers(files["vite.config.ts"] ?? "")
        ? [`vite.config.ts sets process.env.${RUN_EXTERNAL}, which check and fix set now`]
        : []),
      ...SVELTE_TOOLS.flatMap((name) =>
        deps[name] === VERSIONS[name] ? [] : [`${name} is ${deps[name]}, not ${VERSIONS[name]}`],
      ),
    ]);
  },
  fix: {
    in: "files",
    apply: (dir, std) => {
      const pkg = readPkg(dir);
      if (!onSvelteKit(pkg)) return;
      rmSync(join(dir, SVELTE_TSCONFIG), { force: true });
      editFile(join(dir, "vite.config.ts"), withoutMappers);
      const versions = versionsIn(std);
      const dev: Record<string, string> = { ...pkg.devDependencies };
      for (const name of SVELTE_TOOLS) {
        const version = versions[name];
        if (version && !pkg.dependencies?.[name]) dev[name] = version;
      }
      pkg.devDependencies = Object.fromEntries(
        Object.entries(dev).sort(([a], [b]) => a.localeCompare(b)),
      );
      writePkg(dir, pkg);
    },
  },
};

export const VERSION_RULES: Rule[] = [
  {
    id: "tools-node",
    holdable: true,
    check: ({ pkg }) => {
      const runtime = pkg.devEngines?.runtime;
      const drift: string[] = [];
      if (runtime?.version !== node?.version) {
        drift.push(`devEngines asks for Node ${runtime?.version}, not ${node?.version}`);
      }
      if (runtime?.onFail !== node?.onFail) {
        drift.push(`devEngines Node onFail is ${runtime?.onFail}, not ${node?.onFail}`);
      }
      if (pkg.engines?.node !== standard.engines?.node) {
        drift.push(`engines asks for Node ${pkg.engines?.node}, not ${standard.engines?.node}`);
      }
      return { value: runtime?.version, drift };
    },
    fix: {
      in: "files",
      apply: (dir, std) => {
        const want = readPkg(std);
        const pkg = readPkg(dir);
        pkg.devEngines = { ...pkg.devEngines, runtime: want.devEngines?.runtime };
        pkg.engines = { ...pkg.engines, node: want.engines?.node };
        writePkg(dir, pkg);
      },
    },
  },
  {
    id: "tools-pnpm",
    holdable: true,
    check: ({ pkg }) => {
      const drift: string[] = [];
      if (pkg.packageManager !== `pnpm@${pnpm}`) {
        drift.push(`packageManager is ${pkg.packageManager}, not pnpm@${pnpm}`);
      }
      const engine = pkg.devEngines?.packageManager;
      if (engine?.version !== pnpm) {
        drift.push(`devEngines pins pnpm ${engine?.version}, not ${pnpm}`);
      }
      if (engine?.onFail !== "download") {
        drift.push(`devEngines pnpm onFail is ${engine?.onFail}, not download`);
      }
      return { value: pkg.packageManager?.replace(/^pnpm@/, ""), drift };
    },
    fix: {
      in: "files",
      apply: (dir, std) => {
        const want = readPkg(std);
        const pkg = readPkg(dir);
        pkg.packageManager = want.packageManager;
        pkg.devEngines = { ...pkg.devEngines, packageManager: want.devEngines?.packageManager };
        writePkg(dir, pkg);
      },
    },
  },
  version("tools-types-node", "@types/node"),
  {
    id: "tools-vite-plus",
    holdable: true,
    check: ({ pkg, deps, vitePlus: own }) => {
      if (!own) return { drift: ["not on Vite+"] };
      const drift: string[] = [];
      if (own !== vitePlus) drift.push(`vite-plus is ${own}, not ${vitePlus}`);
      const peer = pkg.peerDependencies?.["vite-plus"];
      if (peer && peer !== `^${vitePlus}`) {
        drift.push(`the peer vite-plus is ${peer}, not ^${vitePlus}`);
      }
      if (deps.vite) drift.push(`depends on vite ${deps.vite} directly`);
      return { value: own, drift };
    },
    // A repository not on Vite+ moves by hand.
    fix: {
      in: "files",
      apply: (dir, std) => {
        pin(dir, std, "vite-plus");
        const pkg = readPkg(dir);
        if (!pkg.peerDependencies?.["vite-plus"]) return;
        pkg.peerDependencies["vite-plus"] = `^${versionsIn(std)["vite-plus"]}`;
        writePkg(dir, pkg);
      },
    },
  },
  {
    id: "tools-typescript",
    holdable: true,
    check: ({ deps }) =>
      drifted(
        COMPILERS.filter((name) => deps[name]).map(
          (name) => `has ${name}, which no check needs, since Vite+ type-checks with tsrs`,
        ),
      ),
    fix: {
      in: "files",
      apply: (dir) => {
        const pkg = readPkg(dir);
        const has = (field: "dependencies" | "devDependencies") =>
          COMPILERS.some((name) => pkg[field]?.[name]);
        if (!has("dependencies") && !has("devDependencies")) return;
        for (const field of ["dependencies", "devDependencies"] as const)
          for (const name of COMPILERS) delete pkg[field]?.[name];
        writePkg(dir, pkg);
      },
    },
  },
  svelteCheck,
  atLeast("tools-prose", "@amitkaps/prose"),
  atLeast("tools-markz", "@amitkaps/markz"),
  // No tool keeps a repository from craftz, so its version can't be held.
  packed(version("tools-craftz", CRAFTZ, false)),
  version("tools-cf", "cf"),
  {
    id: "tools-beta",
    check: ({ deps, files }) => {
      const pre = Object.entries(deps).filter(([, value]) => PRERELEASE.test(value));
      if (!pre.length) return undefined;
      // A library the repository ignores in pnpm's settings, with its reason, may be on a
      // pre-release. `tools-ignored` holds it to an exact version.
      const text = files[WORKSPACE];
      const ignored = (text ? heldIn(text).held : []).filter((it) => it.reason);
      return drifted(
        pre.flatMap(([name, value]) => {
          // A tool the reference pins on a pre-release, as Vite+ may pin tsrs, is that exact build.
          if (VERSIONS[name] === value) return [];
          if (!ignored.some((it) => it.name === name))
            return [`${name} is on a pre-release, ${value}`];
          return /^\d/.test(value) ? [] : [`${name} is ${value}, not an exact build`];
        }),
      );
    },
  },
  version("tools-publint", "publint"),
  version("tools-playwright", "@playwright/test"),
  owns("tools-workspace", [WORKSPACE]),
  {
    id: "tools-ignored",
    check: ({ files, deps }) => {
      const text = files[WORKSPACE];
      if (!text) return undefined;
      const { held, odd } = heldIn(text);
      if (!held.length && !odd.length) return undefined;
      return drifted([
        ...odd.map((line) => `${WORKSPACE} has "${line}", which isn't in an ignoreDeps list`),
        ...held.flatMap(({ name, reason }) => [
          ...(deps[name] ? [] : [`${name} is ignored, but isn't a dependency`]),
          ...(name in VERSIONS ? [`${name} is a tool craftz moves, so hold its rule instead`] : []),
          ...(reason ? [] : [`${name} is ignored with no reason above it`]),
          ...(/^[\^~]/.test(deps[name] ?? "")
            ? [`${name} is ${deps[name]}, which lets a fresh install take a newer release`]
            : []),
        ]),
      ]);
    },
  },
];
