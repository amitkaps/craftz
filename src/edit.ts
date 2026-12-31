/** @prose
 * # Editing a repository's files
 *
 * The fixes that edit `vite.config.ts` and `cloudflare.config.ts`, code a repository writes
 * itself, to write in the values the rules set and add the task `verify`
 * runs. [rules.ts](rules.ts) reads and writes the files, and keeps only the
 * rules. CI and pnpm's settings are craftz's, written whole.
 *
 * An edit takes a file's text and gives back the fixed text. It finds where to write by parsing
 * the config, as [config.ts](config.ts) does, and writes there, so the rest of the file stays as
 * it was. A config it can't place the edit in comes back unchanged, so its check still drifts.
 *
 * A fix that moves repositories off an old layout is deleted once every repository is past it.
 */
import {
  type Node,
  at,
  exported,
  keyOf,
  literal,
  nodes,
  parsed,
  passedTo,
  properties,
  within,
} from "./config.ts";
import { type Config, keyed, written } from "./ruled.ts";

/** @prose
 * # The values a config writes out
 *
 * The toolchain's and the releases' fixes write their values into the config, each key at its
 * path, like `lint.options.typeAware`. A key that's there with another value has the value
 * replaced. A missing key goes in the deepest block the path reaches, after its last key, so
 * `fmt: { ignorePatterns }` gains `proseWrap`, and a config with no `lint` gains the whole block.
 *
 * Where the path meets something that isn't an object, like `lint: shared`, the edit stops, and
 * the check still drifts, naming the key to set by hand. The edit writes each value on one line,
 * as `written` spells it, and `vp check --fix` lays it out after.
 */

// The paths to each value in a block, with the value, like `[["fmt", "proseWrap"], "never"]`.
const leaves = (value: unknown, path: string[] = []): [string[], unknown][] =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value).flatMap(([key, it]) => leaves(it, [...path, key]))
    : [[path, value]];

// A value as text to compare, with a regex as it's written, since JSON has none.
const compared = (value: unknown): string | undefined =>
  JSON.stringify(value, (_, it: unknown) => (it instanceof RegExp ? String(it) : it));

// Lists a repository may add to, like the plugins its own lint rules need. The rule asks that its
// entries are there, and the fix keeps what else the list holds.
const ADDITIVE = ["lint.plugins", "test.exclude", "run.tasks.checked.cache.env"];

// What a path's value is to be, by what the config has. An additive list is the config's own with
// the missing entries after it, or nothing where it holds them all.
function wanted(have: unknown, path: string[], value: unknown): unknown {
  if (!ADDITIVE.includes(path.join(".")) || !Array.isArray(have) || !Array.isArray(value)) {
    return value;
  }
  const had: unknown[] = have;
  const missing: unknown[] = value.filter((it) => !had.includes(it));
  return missing.length ? [...had, ...missing] : had;
}

/** Each value in `values` that a config sets otherwise, or not at all, by its path. */
export const unlike = (vite: string, values: Config): [string[], unknown][] =>
  leaves(values)
    .map(([path, value]): [string[], unknown] => {
      const have = literal(at(exported(vite), path));
      return [path, wanted(have, path, value)];
    })
    .filter(([path, value]) => compared(literal(at(exported(vite), path))) !== compared(value));

// Adds `key: value` to an object node, after its last key, or as its only one.
function withKey(text: string, object: Node, name: string, value: string, top: boolean): string {
  const key = keyed(name);
  const last = (object["properties"] as Node[]).at(-1);
  if (!last) return `${text.slice(0, object.start)}{ ${key}: ${value} }${text.slice(object.end)}`;
  const comma = text[last.end] === ",";
  const after = last.end + (comma ? 1 : 0);
  const line = /^\s*/.exec(text.slice(text.lastIndexOf("\n", last.start) + 1, last.start))?.[0];
  const multiline = text.slice(object.start, object.end).includes("\n");
  const gap = multiline ? `${top ? "\n\n" : "\n"}${line}` : " ";
  return `${text.slice(0, after)}${comma ? "" : ","}${gap}${key}: ${value}${comma && multiline ? "," : ""}${text.slice(after)}`;
}

// An additive list with its missing entries written after its last one, so what the config works
// out inside it, like a spread, stays. `undefined` where the node isn't an array of its own.
function appended(text: string, node: Node, value: unknown): string | undefined {
  const elements = node["elements"];
  if (node.type !== "ArrayExpression" || !Array.isArray(elements) || !Array.isArray(value)) return;
  const have = literal(node) as unknown[];
  const missing = value.filter((it) => !have.includes(it)).map(written);
  const last = (elements as Node[]).at(-1);
  if (!missing.length) return text;
  if (!last) return `${text.slice(0, node.start)}[${missing.join(", ")}]${text.slice(node.end)}`;
  return `${text.slice(0, last.end)}, ${missing.join(", ")}${text.slice(last.end)}`;
}

// A config with `value` at `path`, or as it was where the path can't be reached.
function withValue(text: string, path: string[], value: unknown): string {
  let object = exported(text);
  for (const [i, key] of path.entries()) {
    // A literal where the path goes on, like a count that's become counts by band, is replaced by
    // the object the path needs. What the config works out, like a variable, stays out of reach.
    if (object?.type === "Literal" && i > 0) {
      const rest = path.slice(i).reduceRight<unknown>((it, inner) => ({ [inner]: it }), value);
      return `${text.slice(0, object.start)}${written(rest)}${text.slice(object.end)}`;
    }
    if (object?.type !== "ObjectExpression") return text;
    const node = at(object, [key]);
    if (!node) {
      const rest = path.slice(i + 1).reduceRight<unknown>((it, inner) => ({ [inner]: it }), value);
      return withKey(text, object, key, written(rest), i === 0);
    }
    if (i === path.length - 1) {
      const added = ADDITIVE.includes(path.join(".")) ? appended(text, node, value) : undefined;
      if (added !== undefined) return added;
      return `${text.slice(0, node.start)}${written(value)}${text.slice(node.end)}`;
    }
    object = node;
  }
  return text;
}

/** A Vite config with each of `values` set at its path, where the path can be reached. */
export const withValues = (vite: string, values: Config): string =>
  unlike(vite, values).reduce((text, [path, value]) => withValue(text, path, value), vite);

/** A config whose value at `key` is exactly `value`. What it holds there that `value` leaves out
 *  goes, where `withValues` alone would keep it. */
export function withWhole(text: string, key: string, value: unknown): string {
  const set = withValues(text, { [key]: value });
  const kept = new Set(leaves(value).map(([path]) => path.join(".")));
  return leaves(literal(at(exported(set), [key])))
    .filter(([path]) => !kept.has(path.join(".")))
    .reduce((it, [path]) => withoutKey(it, [key, ...path]), set);
}

/** A config without the key at `path`, and without the object that held it where it was the
 *  only key, as it was where the path can't be reached. It removes the key's line, and the
 *  comments above it, so it suits a config the formatter has laid out. */
export function withoutKey(text: string, path: string[]): string {
  const parent = path.length > 1 ? at(exported(text), path.slice(0, -1)) : exported(text);
  const held = nodes(parent?.["properties"]);
  const i = held.findIndex((it) => it.type === "Property" && keyOf(it) === path.at(-1));
  const property = held[i];
  if (!parent || !property) return text;
  if (path.length > 1 && held.length === 1) return withoutKey(text, path.slice(0, -1));
  // From after the key before it, or the brace, so the comments above it go too. The comma before
  // it stays, unless it's the last key of a list on one line, which has none after it.
  const previous = held[i - 1];
  const comma = text[property.end] === ",";
  const separated = previous && text[previous.end] === "," && (comma || i < held.length - 1);
  const start = previous ? previous.end + (separated ? 1 : 0) : parent.start + 1;
  const end = property.end + (comma ? 1 : 0);
  return text.slice(0, start) + text.slice(end);
}

/** @prose
 * # Running verify
 *
 * `verify` is `vp run --no-bail --log grouped all`, and `all` is a task in `vite.config.ts` that runs the
 * repository's scripts side by side, one for each entry in its `dependsOn`.
 *
 * `scripts-verify`'s fix moves a `verify` that chained them with `&&` into that list, and adds
 * the `run` block after the config's last key. A config that already has a `run` block comes
 * back unchanged, so the task is added by hand.
 *
 * `check`, `test` and `build` are cached, as the tasks `checked`, `tested` and `built`, since
 * what they read is the working tree and the installed packages. The cache tracks each file and
 * folder they read, so an edit, a new file or an upgrade runs them again. `check` is most of a
 * large repository's `verify`, and a cache hit replays it in under a second.
 *
 * `site` stays uncached. `prose build` publishes the last commit, read with `git archive`, and
 * stamps it with that commit and its tag, which the cache doesn't see. A new commit replayed the
 * old site, stamped with the old commit. `all` runs nothing of its own. `verify` is what CI, `pr`
 * and a release trust.
 */

/** The scripts the config's `all` task depends on, or `undefined` without one. */
export function allOf(vite: string): string[] | undefined {
  const list = literal(at(exported(vite), ["run", "tasks", "all", "dependsOn"]));
  return Array.isArray(list) ? list.filter((it) => typeof it === "string") : undefined;
}

/**
 * The scripts `all` runs, each as the task that runs it: the script's own name, or a task of the
 * repository's whose command is `pnpm run <script>`. A task can't share a script's name, so
 * `checked`, `tested` and `built` are how `check`, `test` and `build` are cached. `undefined`
 * without an `all` task.
 */
export function allRuns(vite: string): string[] | undefined {
  const names = allOf(vite);
  if (!names) return undefined;
  const tasks = literal(at(exported(vite), ["run", "tasks"]));
  const defined = tasks && typeof tasks === "object" ? (tasks as Record<string, unknown>) : {};
  return names.map((name) => {
    const task = defined[name];
    const command =
      task && typeof task === "object" ? (task as { command?: unknown }).command : undefined;
    const script =
      typeof command === "string" ? /^pnpm run ([\w:-]+)$/.exec(command)?.[1] : undefined;
    return script ?? name;
  });
}

// The cached scripts, and the task each is run as, since a task can't share a script's name.
const CACHED: Record<string, string> = { check: "checked", test: "tested", build: "built" };

// The variables a cached task reads, by its script. Vite+ passes a task only the variables its
// cache names, and `align --candidate` sets `CRAFTZ_PACKED` so `check` passes a packed craftz.
// They're in the fingerprint, so a candidate's pass never replays as a release's.
const ENV: Record<string, string[]> = { check: ["CRAFTZ_PACKED"] };

// What a cached task leaves out of its inputs: `.prose`, which `site` writes, `dist` for `checked`
// and `tested`, which `built` writes, and for a SvelteKit repository what `check` rewrites as they
// read it.
const left = (it: string, scripts: string[], kit: boolean): string[] => [
  ...(scripts.includes("site") ? ["!.prose/**"] : []),
  ...(it !== "build" && scripts.includes("build") ? ["!dist/**"] : []),
  ...(kit ? ["!.svelte-kit/**", "!node_modules/$app/**"] : []),
];

/**
 * The `run` block whose `all` task runs these scripts, as a config's key, indented. The cached
 * tasks leave out what the steps beside them write. That's `.prose`, which `site` writes, and for
 * `checked` and `tested`, the `dist` that `built` writes. A fresh checkout has neither, so a cache
 * that counted them missed.
 */
export const runBlock = (scripts: string[], kit = false): string => {
  const cached = scripts.filter((it) => CACHED[it]);
  const tasks = cached.map((it) => {
    const input = left(it, scripts, kit);
    const env = ENV[it];
    const keys = [
      ...(input.length
        ? [`input: [{ auto: true }, ${input.map((i) => JSON.stringify(i)).join(", ")}]`]
        : []),
      ...(env ? [`env: ${JSON.stringify(env)}`] : []),
    ];
    const cache = keys.length ? `, cache: { ${keys.join(", ")} }` : "";
    return `      ${CACHED[it]}: { command: "pnpm run ${it}"${cache} },\n`;
  });
  const names = scripts.map((it) => JSON.stringify(CACHED[it] ?? it)).join(", ");
  return `  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
${tasks.join("")}      all: { command: "true", cache: false, dependsOn: [${names}] },
    },
  },
`;
};

/** A Vite config whose `all` task runs these scripts, added after its last key. */
export function withVerify(vite: string, scripts: string[], kit = false): string {
  const config = exported(vite);
  const last = properties(config).at(-1);
  if (!last || at(config, ["run"])) return vite;
  const comma = vite[last.end] === ",";
  const after = last.end + (comma ? 1 : 0);
  const block = runBlock(scripts, kit).trimEnd();
  return `${vite.slice(0, after)}${comma ? "" : ","}\n\n${block}${vite.slice(after)}`;
}

/** @prose
 * # The cached form
 *
 * A repository whose `all` ran `check`, `test` or `build` as a script is moved to the cached
 * form. It gets `run.cache`, the tasks `checked`, `tested` and `built`, an uncached `all`, and
 * `dependsOn` lists that name the tasks.
 *
 * A task of the repository's own stays as it is, and so does a cache it set on a cached task,
 * since only it knows what that task reads. A `run` block that isn't plain values, or has no
 * `all`, is left alone, so its check still drifts.
 */

// The values the cached form sets in a config, or `undefined` where it has no `all` to go on.
function cachedValues(vite: string, scripts: string[], kit: boolean): Config | undefined {
  const names = allOf(vite);
  if (!names) return undefined;
  const found = literal(at(exported(vite), ["run", "tasks"]));
  const defined = (found && typeof found === "object" ? found : {}) as Record<string, unknown>;
  const own = (name: string): { command?: unknown; cache?: unknown; dependsOn?: unknown } => {
    const task = defined[name];
    return task && typeof task === "object" ? task : {};
  };
  // `test` or `build` as the script, which no task of that name stands in for.
  const renamed = (list: unknown): string[] | undefined =>
    Array.isArray(list) && list.some((it) => typeof it === "string" && CACHED[it] && !defined[it])
      ? list.map((it: string) => (!defined[it] ? (CACHED[it] ?? it) : it))
      : undefined;
  const tasks: Config = {};
  for (const script of Object.keys(CACHED)) {
    const task = CACHED[script]!;
    const runs = names.includes(script) || names.includes(task);
    if (!scripts.includes(script) || !runs) continue;
    const command = own(task).command;
    if (command !== undefined && command !== `pnpm run ${script}`) continue;
    const input = left(script, scripts, kit);
    const mine = own(task).cache;
    const env = ENV[script];
    const cache = {
      ...(input.length && mine === undefined ? { input: [{ auto: true }, ...input] } : {}),
      // A task the repository caches its own way still reads what craftz passes it.
      ...(env && mine !== false ? { env } : {}),
    };
    tasks[task] = {
      command: `pnpm run ${script}`,
      ...(Object.keys(cache).length ? { cache } : {}),
    };
  }
  tasks["all"] = { cache: false, dependsOn: renamed(names) ?? names };
  for (const name of Object.keys(defined)) {
    const dependsOn = renamed(own(name).dependsOn);
    if (name !== "all" && dependsOn) tasks[name] = { dependsOn };
  }
  return { run: { cache: CACHE, tasks } };
}

/** What the cached form sets that a config sets otherwise, by its path, for the check to name. */
export function uncached(vite: string, scripts: string[], kit = false): [string[], unknown][] {
  const values = cachedValues(vite, scripts, kit);
  if (!values) return [];
  const found = unlike(vite, values);
  // `cache: false` is no block to set keys in, so it's the one thing to set.
  return plainCache(vite)
    ? found
    : [[["run", "cache"], CACHE], ...found.filter(([path]) => path[1] !== "cache")];
}

const CACHE = { scripts: false, tasks: true };

// Whether `run.cache` is a block of keys, or not there, as the cached form sets keys in it.
const plainCache = (vite: string): boolean => {
  const node = at(exported(vite), ["run", "cache"]);
  return !node || node.type === "ObjectExpression";
};

/** A Vite config in the cached form, where its `run` block can be edited. */
export function withCached(vite: string, scripts: string[], kit = false): string {
  const values = cachedValues(vite, scripts, kit);
  if (!values) return vite;
  const text = plainCache(vite) ? vite : withValue(vite, ["run", "cache"], {});
  return withValues(text, values);
}

/** @prose
 * # SvelteKit's shared tsconfig
 *
 * SvelteKit 3 writes `node_modules/$app/tsconfig.json` for every task, whatever its `outDir`.
 * Its `rootDirs` names that folder, so tasks side by side rewrote the file under each other, and a
 * build read half of it. SvelteKit leaves a file whose content hasn't changed. So the config pins
 * `rootDirs` to the default folder, which `check` reads, and no task writes it again.
 *
 * [sveltejs/kit#17681](https://github.com/sveltejs/kit/issues/17681) reports it. Its open fix,
 * #17683, replaces the file whole, which ends the half-read file but not the other task's
 * `rootDirs`. So the pin stays until `rootDirs` no longer follows `outDir`.
 *
 * The function types its argument and returns a new object, since SvelteKit passes `any`, which
 * a repository's lint may refuse to read.
 *
 * SvelteKit marks `typescript.config` deprecated, and offers nothing else that changes the
 * generated file. Overriding `rootDirs` in a repository's own `tsconfig.json` leaves each task
 * writing it. Running the tasks one after another was ruled out, since it would add about a
 * minute to a large repository's `verify`.
 */
const ROOT_DIRS = ["../..", "../../.svelte-kit/types"];

const PIN = `
// oxlint-disable-next-line typescript/no-deprecated -- the one way to give every task the same tsconfig
typescript: {
  config: (config: Record<string, object>) => ({
    ...config,
    compilerOptions: { ...config["compilerOptions"], rootDirs: ${written(ROOT_DIRS)} },
  }),
},`;

/** Whether `sveltekit()`'s `typescript.config` sets `rootDirs` to the default folder. */
export function pinsRootDirs(vite: string): boolean {
  const config = at(passedTo(vite, "sveltekit"), ["typescript", "config"]);
  // Set as a key of the object it returns, or by assignment to the one it's given.
  return (config ? within(config) : []).some((node) => {
    const assigned =
      node.type === "AssignmentExpression" &&
      ((node["left"] as Node)["property"] as Node | undefined)?.["name"] === "rootDirs";
    const value = assigned ? (node["right"] as Node) : at(node, ["rootDirs"]);
    return compared(literal(value)) === compared(ROOT_DIRS);
  });
}

/** A Vite config with the pin first in `sveltekit()`'s options, where they set no `typescript`. */
export function withRootDirs(vite: string): string {
  const options = passedTo(vite, "sveltekit");
  if (!options || at(options, ["typescript"])) return vite;
  const inside = options.start + 1;
  return `${vite.slice(0, inside)}${PIN}${vite.slice(inside)}`;
}

/** @prose
 * # The variable a config used to set
 *
 * tsrs runs the tsconfig's content mapper only when `TSRS_LINT_RUN_EXTERNAL_CODE` allows it.
 * craftz 0.43 and before set it in a SvelteKit `vite.config.ts`, which the lint loaded first.
 * Vite+ 1.11.1 no longer loads the config in the lint's process, so the line does nothing there.
 * The scripts set it now, as [scripts.ts](rules/scripts.ts) says, and the fix takes the line out.
 */
export const RUN_EXTERNAL = "TSRS_LINT_RUN_EXTERNAL_CODE";

// The comment craftz wrote above the line, which goes with it.
const MAPPERS_COMMENT =
  "// tsrs-lint runs the tsconfig's content mappers only when told it may (voidzero-dev/vite-plus#3476).";

// The name a member expression reads, as in `a.b` or `a["b"]`.
const member = (node: Node | undefined): unknown => {
  const property = node?.["property"] as Node | undefined;
  return node?.["computed"] ? literal(property) : property?.["name"];
};

// Whether `node` is `process.env`.
const isEnv = (node: Node | undefined): boolean =>
  node?.type === "MemberExpression" &&
  (node["object"] as Node)["name"] === "process" &&
  member(node) === "env";

// The statement that sets `process.env.TSRS_LINT_RUN_EXTERNAL_CODE` to `"1"` as the config loads.
const mappersLine = (vite: string): Node | undefined =>
  nodes(parsed(vite)?.["body"]).find((statement) => {
    const set = statement["expression"] as Node | undefined;
    const left = set?.["left"] as Node | undefined;
    return (
      set?.type === "AssignmentExpression" &&
      left?.type === "MemberExpression" &&
      isEnv(left["object"] as Node) &&
      member(left) === RUN_EXTERNAL &&
      literal(set["right"] as Node) === "1"
    );
  });

/** Whether the config sets the variable itself, as craftz 0.43 and before wrote it. */
export const setsMappers = (vite: string): boolean => Boolean(mappersLine(vite));

/** A Vite config without the line that sets the variable, or its comment. */
export function withoutMappers(vite: string): string {
  const line = mappersLine(vite);
  if (!line) return vite;
  const above = vite.slice(0, line.start).trimEnd();
  const before = above.endsWith(MAPPERS_COMMENT)
    ? above.slice(0, -MAPPERS_COMMENT.length).trimEnd()
    : above;
  return `${before}${before && "\n\n"}${vite.slice(line.end).trimStart()}`;
}
