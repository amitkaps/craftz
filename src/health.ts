/** @prose
 * # Code health
 *
 * How much of a repository's code is past a target for how easy it is to read and change. Oxlint's
 * own rules count it, by complexity, nesting, parameters and the lines of code in a function or a
 * file. [`tools-code-health`](../docs/rules.md#tools-code-health) holds each count to the one
 * [`craftz.config.ts`](departures.ts) records, which only goes down.
 *
 * Package size and speed are measures of their own. A lint rule at the target would fail every
 * place past it today, and each would need a disable comment, which hides it. A count lets the
 * places stay while it stops new ones, and `craftz fix` lowers the record as they go. It runs the
 * oxlint Vite+ installs, without types, so it takes well under a second.
 */
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { discard, temporary } from "./temp.ts";

/** One of the measures, by its name in the record, and the oxlint rule that finds it. */
type Measure = {
  name: string;
  rule: string;
  target: number;
  // What a place past the target is, as a count of them reads, like "3 functions over 50 lines".
  words: string;
  // Whether a test file counts. A long test file costs less than a long source file.
  tests: boolean;
};

// Lines count code only, so a comment that explains the code doesn't count against it.
const CODE = { skipBlankLines: true, skipComments: true };

/** The measures and their targets. A place is past a target when it's over it. */
export const MEASURES: Measure[] = [
  {
    name: "complexity",
    rule: "complexity",
    target: 20,
    words: "functions with a complexity over 20",
    tests: true,
  },
  {
    name: "functionLoc",
    rule: "max-lines-per-function",
    target: 50,
    words: "functions over 50 lines",
    tests: true,
  },
  {
    name: "depth",
    rule: "max-depth",
    target: 4,
    words: "blocks nested over 4 deep",
    tests: true,
  },
  {
    name: "params",
    rule: "max-params",
    target: 4,
    words: "functions with over 4 parameters",
    tests: true,
  },
  {
    name: "fileLoc",
    rule: "max-lines",
    target: 300,
    words: "source files over 300 lines",
    tests: false,
  },
];

const options = (measure: Measure) =>
  measure.rule.startsWith("max-lines") ? { max: measure.target, ...CODE } : { max: measure.target };

/** The places past each measure's target, as `file:line`, by the measure's name. */
export type Places = Record<string, string[]>;

// A test file, by where it is or what it's named.
const isTest = (file: string): boolean =>
  file.split("/")[0] === "tests" || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);

// The oxlint that the folder's own Vite+ runs, or undefined where Vite+ isn't installed. pnpm links
// a dependency into the folder's own `node_modules`, so that's where it's looked for. Node's
// resolution would also search `NODE_PATH`, which pnpm sets for a script, and find Vite+ for a
// folder with nothing installed.
function oxlint(dir: string): string | undefined {
  const plus = join(dir, "node_modules", "vite-plus", "package.json");
  if (!existsSync(plus)) return undefined;
  // From where pnpm keeps it, since oxlint is installed beside it there, not beside the link.
  const from = createRequire(realpathSync(plus));
  return join(dirname(from.resolve("oxlint/package.json")), "bin", "oxlint");
}

/**
 * The files `dir`'s lint leaves out, as Vite+ reads its config, or why they can't be read. The
 * config is loaded by Vite's own loader, in a process of its own since a check doesn't wait. So a
 * list written as a variable or imported counts, as it does for `vp lint`, and a repository
 * measures only its own code. Measuring without the list would reach a file left out on purpose,
 * like a vendored app, so a config that can't be loaded fails.
 */
export function lintIgnored(dir: string): string[] | string {
  const load = `import { loadConfigFromFile } from "vite-plus";
const loaded = await loadConfigFromFile({ command: "build", mode: "production" }, undefined, process.cwd(), "silent");
console.log(JSON.stringify(loaded?.config?.lint?.ignorePatterns ?? []));`;
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", load], {
    cwd: dir,
    encoding: "utf8",
  });
  if (run.status !== 0) return `vite.config.ts can't be loaded: ${run.stderr.trim()}`;
  const patterns: unknown = JSON.parse(run.stdout);
  return Array.isArray(patterns) && patterns.every((it) => typeof it === "string")
    ? patterns
    : "lint.ignorePatterns isn't a list of patterns";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// One diagnostic of oxlint's JSON, as a measure's rule and the place, or a throw where it isn't
// one, since a diagnostic this can't read would miss a place.
function place(diagnostic: unknown): [string, string] {
  if (!isRecord(diagnostic) || typeof diagnostic["filename"] !== "string")
    throw new Error(`oxlint wrote a diagnostic craftz can't read: ${JSON.stringify(diagnostic)}`);
  const code = diagnostic["code"];
  const rule = typeof code === "string" ? /\((.+)\)$/.exec(code)?.[1] : undefined;
  // A diagnostic with no rule is a file oxlint couldn't parse, so it measured nothing there.
  if (!rule)
    throw new Error(
      `oxlint can't parse ${diagnostic["filename"]}: ${String(diagnostic["message"])}`,
    );
  const labels = diagnostic["labels"];
  const label: unknown = Array.isArray(labels) ? labels[0] : undefined;
  const span = isRecord(label) ? label["span"] : undefined;
  const line = isRecord(span) && typeof span["line"] === "number" ? `:${span["line"]}` : "";
  return [rule, `${diagnostic["filename"]}${line}`];
}

/**
 * The places past each measure's target in `dir`, which oxlint finds where `vp lint` would lint.
 * `undefined` where Vite+ isn't installed, and why where the files it leaves out can't be read.
 */
export function placesIn(dir: string): Places | string | undefined {
  const bin = oxlint(dir);
  if (!bin) return undefined;
  const ignore = lintIgnored(dir);
  if (typeof ignore === "string") return ignore;
  const config = {
    plugins: [],
    // Oxlint runs its correctness rules unless told not to, and only the measures are read.
    categories: { correctness: "off" },
    rules: Object.fromEntries(MEASURES.map((it) => [it.rule, ["error", options(it)]])),
  };
  const folder = temporary("craftz-health-");
  try {
    const file = join(folder, "oxlint.json");
    writeFileSync(file, JSON.stringify(config));
    // Installed packages aren't the repository's code, even where no `.gitignore` says so.
    const ignored = ["**/node_modules/**", ...ignore].flatMap((it) => ["--ignore-pattern", it]);
    const run = spawnSync(
      bin,
      ["-c", file, "--format", "json", "--no-error-on-unmatched-pattern", ...ignored, "."],
      {
        cwd: dir,
        encoding: "utf8",
        maxBuffer: 1 << 28,
      },
    );
    if (run.error) throw run.error;
    const out: unknown = JSON.parse(run.stdout);
    const diagnostics = isRecord(out) ? out["diagnostics"] : undefined;
    if (!Array.isArray(diagnostics)) throw new Error("oxlint wrote no diagnostics");
    const places: Places = Object.fromEntries(MEASURES.map((it) => [it.name, []]));
    for (const diagnostic of diagnostics) {
      const [rule, where] = place(diagnostic);
      const measure = MEASURES.find((it) => it.rule === rule);
      if (!measure) throw new Error(`oxlint ran a rule craftz didn't ask for: ${rule}`);
      if (measure.tests || !isTest(where)) places[measure.name]?.push(where);
    }
    for (const each of Object.values(places)) each.sort();
    return places;
  } finally {
    discard(folder);
  }
}

/** @prose
 * # The record
 *
 * `codeHealth` in `craftz.config.ts` holds each measure as its target and how many places are over
 * it, like `functionLoc: { target: 50, over: 15 }`, so the file says what its numbers count.
 *
 * The target is the one here, written beside the count it was measured against. A count against
 * another target says nothing about this one, so the check fails it, and the fix records a new
 * count.
 */
export type Entry = { target: number; over: number };

/** What a repository records, by measure. */
export type Recorded = Record<string, Entry>;

/** A record with nothing over any target, which a new repository starts with. */
export const NONE: Recorded = Object.fromEntries(
  MEASURES.map((it) => [it.name, { target: it.target, over: 0 }]),
);

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** What `codeHealth` records, or the reason it can't be read. */
export function recorded(value: unknown): Recorded | string {
  if (value === undefined) return {};
  if (!isRecord(value)) return "codeHealth isn't an object of measures";
  const entries: Recorded = {};
  for (const [name, entry] of Object.entries(value)) {
    if (!MEASURES.some((it) => it.name === name)) return `codeHealth.${name} isn't a measure`;
    if (!isRecord(entry) || !isCount(entry["target"]) || !isCount(entry["over"]))
      return `codeHealth.${name} isn't a target and a count over it`;
    entries[name] = { target: entry["target"], over: entry["over"] };
  }
  return entries;
}

/** Where each count differs from the record, in words, which is nothing when none does. */
export function healthDrift(places: Places, record: Recorded): string[] {
  return MEASURES.flatMap(({ name, target, words }) => {
    const found = places[name] ?? [];
    const was = record[name];
    if (was === undefined)
      return [`records no count of ${words}, which is ${found.length}: \`craftz fix\` records it`];
    if (was.target !== target)
      return [
        `records ${name} against a target of ${was.target}, not ${target}: \`craftz fix\` records it again`,
      ];
    if (found.length > was.over)
      return [`has ${found.length} ${words}, over the ${was.over} recorded: ${found.join(", ")}`];
    if (found.length < was.over)
      return [
        `has ${found.length} ${words}, under the ${was.over} recorded: \`craftz fix\` lowers it`,
      ];
    return [];
  });
}

/** The record with each count that's missing, measured against another target or gone down set
 *  to what's found. A count that went up stays, since a fix never raises it. */
export const lowered = (places: Places, record: Recorded): Recorded =>
  Object.fromEntries(
    MEASURES.map(({ name, target }) => {
      const found = places[name]?.length ?? 0;
      const was = record[name];
      const over = was && was.target === target ? Math.min(was.over, found) : found;
      return [name, { target, over }];
    }),
  );
