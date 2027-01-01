/** @prose
 * # Code health
 *
 * How much of a repository's code is past a target for how easy it is to read and change. Oxlint's
 * own rules count it, by the size of each function and file, the modules a file imports, and the
 * imports that close a cycle. [`tools-code-health`](../docs/rules.md#tools-code-health) holds each
 * count to the one [`craftz.config.ts`](departures.ts) records, which only goes down.
 *
 * Package size and speed are measures of their own. A lint rule at the target would fail every
 * place past it today, and each would need a disable comment, which hides it. A count lets the
 * places stay while it stops new ones, and `craftz fix` lowers the record as they go. It runs the
 * oxlint Vite+ installs, without types, once, and reads each place's size from its message. A
 * cycle has no size, so each import in one counts once.
 *
 * Finding the file each import names is most of the run, and `cycleImports` and `fileImports`
 * share it. The size measures add next to nothing to the parse, so the run stays within
 * [`tools-code-health`](../docs/rules.md#tools-code-health)'s limit.
 */

/** @prose
 * # What isn't measured
 *
 * A measure is a size, past which a place may stay while new ones can't. So a ban, like unused
 * variables or `any`, is a lint rule, since a count of it would allow what lint forbids.
 *
 * `max-statements` is left out as a second size for a function beside `functionLoc`, and
 * `max-nested-callbacks` since it found nothing in four repositories. Coverage, mutation scores
 * and vulnerabilities aren't code health. A percentage hides where a place grew, and an advisory
 * would fail a change that didn't cause it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { writtenStrings } from "./config.ts";
import { slotsOf } from "./messages.ts";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { discard, temporary } from "./temp.ts";
import { valueIn } from "./shape.ts";

/** One of the measures, by its name in the record, and the oxlint rule that finds it. */
type Measured = {
  name: string;
  rule: string;
  // What a place past a band is, as a count of them reads, like "3 source files over 300 lines".
  words: (band: number) => string;
  // Whether a test counts. A long test costs less than long source, and a tangled one doesn't.
  tests: boolean;
  // The plugin whose rule it is, where it isn't oxlint's own.
  plugin?: string;
};

/** A measure of each place's size, past its target and each doubling of it. */
type Sized = Measured & {
  sized: true;
  target: number;
  // The grammar of oxlint's message for a place, as [messages.ts](messages.ts) reads it, with the
  // place's size as `value` and the rule's limit as `max`. One rule says its limit in `help`.
  says: { message: string; help?: string };
};

/** A measure of places with no size, counted in one band at a target of 0. Its rule is a
 *  plugin's, with the options it runs with, and its message is a fixed text. */
type Counted = Measured & {
  sized: false;
  target: 0;
  plugin: string;
  options: Record<string, unknown>;
  says: { message: string };
};

/** A measure, of each place's size or of places with none. */
export type Measure = Sized | Counted;

// Lines count code only, so a comment that explains the code doesn't count against it.
const CODE = { skipBlankLines: true, skipComments: true };

/** The measures and their targets. A place is past a target when it's over it. */
export const MEASURES: Measure[] = [
  {
    name: "complexity",
    sized: true,
    rule: "complexity",
    target: 20,
    words: (band) => `functions with a complexity over ${band}`,
    tests: true,
    says: { message: "{name} has a complexity of {value}. Maximum allowed is {max}." },
  },
  {
    name: "functionLoc",
    sized: true,
    rule: "max-lines-per-function",
    target: 50,
    words: (band) => `source functions over ${band} lines`,
    // A `describe` is one function round a list of tests, so its length says little of either.
    tests: false,
    says: { message: "{name} has too many lines ({value}). Maximum allowed is {max}." },
  },
  {
    name: "depth",
    sized: true,
    rule: "max-depth",
    target: 4,
    words: (band) => `blocks nested over ${band} deep`,
    tests: true,
    says: { message: "Blocks are nested too deeply ({value}). Maximum allowed is {max}." },
  },
  {
    name: "params",
    sized: true,
    rule: "max-params",
    target: 4,
    words: (band) => `functions with over ${band} parameters`,
    tests: true,
    says: { message: "{name} has too many parameters ({value}). Maximum allowed is {max}." },
  },
  {
    name: "fileLoc",
    sized: true,
    rule: "max-lines",
    target: 300,
    words: (band) => `source files over ${band} lines`,
    tests: false,
    says: { message: "File has too many lines ({value}).", help: "Maximum allowed is {max}." },
  },
  {
    name: "fileImports",
    sized: true,
    rule: "max-dependencies",
    plugin: "import",
    target: 10,
    words: (band) => `source files importing over ${band} modules`,
    // A test reaches what it tests and its fixtures, so a wide one costs less than a wide module.
    tests: false,
    says: { message: "File has too many dependencies ({value}). Maximum allowed is {max}." },
  },
  {
    name: "cycleImports",
    sized: false,
    rule: "no-cycle",
    target: 0,
    plugin: "import",
    // Oxlint leaves out an import of types alone unless told, and a type binds as a value does.
    options: { ignoreTypes: false },
    words: () => "imports in a cycle",
    tests: true,
    says: { message: "Dependency cycle detected" },
  },
];

// The rule's name and settings, as oxlint's config takes them.
const configured = (measure: Measure): [string, unknown[]] => [
  measure.plugin ? `${measure.plugin}/${measure.rule}` : measure.rule,
  [
    "error",
    !measure.sized
      ? measure.options
      : measure.rule.startsWith("max-lines")
        ? { max: measure.target, ...CODE }
        : { max: measure.target },
  ],
];

/** @prose
 * # Bands
 *
 * A measure counts the places over its target, and over each doubling of it, like functions over
 * 50, 100, 200 and 400 lines. Each band's count only goes down.
 *
 * So a place that grows into the next band fails the check, wherever it is, and a place can't
 * double unseen. One ceiling at today's worst would guard only the worst place, and the rest could
 * grow up to it.
 *
 * Oxlint runs once, with each rule at its target, and each place's size is read from its message
 * with the measure's grammar. The message's limit must be the target, so the number read is the
 * one the grammar names. A message the grammar doesn't read fails the check, with oxlint's
 * version, since a place it skipped would go uncounted. The bands are then the sizes, doubled
 * from the target until one has none.
 */
export type Bands = Record<number, string[]>;

/** The places over each band of each measure, as `file:line`, by the measure's name. The last band
 *  of each is the first with none. */
export type Places = Record<string, Bands>;

// A test file, by where it is or what it's named. A repository keeps its tests in `tests/` or
// `test/`, as markz does, and a helper there is a test's.
const isTest = (file: string): boolean =>
  ["tests", "test"].includes(file.split("/")[0] ?? "") || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);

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
 * The files `dir`'s lint leaves out, as Vite+ reads its config, or why they can't be read. A list
 * the file writes whole is read from it, as [config.ts](config.ts) says. Any other is read by
 * Vite+'s own `loadUserConfig`, in a process of its own, as `vp lint` reads it. So an imported list
 * counts too, and a repository measures only its own code. Loading takes about a third of a
 * second, a third of a whole `craftz check`, which is why it comes second. Measuring without the
 * list would reach a file left out on purpose, like a vendored app, so a config that can't be
 * loaded fails.
 */
export function lintIgnored(dir: string): string[] | string {
  const file = join(dir, "vite.config.ts");
  const written = existsSync(file)
    ? writtenStrings(readFileSync(file, "utf8"), ["lint", "ignorePatterns"], file)
    : undefined;
  if (written) return written;
  const load = `import { loadUserConfig } from "vite-plus/config";
const loaded = await loadUserConfig({ fields: ["lint"] });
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

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// One diagnostic of oxlint's JSON, as a measure's rule and the place, or a throw where it isn't
// one, since a diagnostic this can't read would miss a place.
function place(diagnostic: unknown): [string, string, string] {
  if (!isRecord(diagnostic) || typeof diagnostic["filename"] !== "string")
    throw new Error(`oxlint wrote a diagnostic craftz can't read: ${JSON.stringify(diagnostic)}`);
  const code = diagnostic["code"];
  const rule = typeof code === "string" ? /\((.+)\)$/.exec(code)?.[1] : undefined;
  // A diagnostic with no rule is a file oxlint couldn't parse, so it measured nothing there.
  if (!rule)
    throw new Error(
      `oxlint can't parse ${diagnostic["filename"]}: ${String(valueIn(diagnostic, "message"))}`,
    );
  const labels = diagnostic["labels"];
  const label: unknown = Array.isArray(labels) ? labels[0] : undefined;
  const span = isRecord(label) ? label["span"] : undefined;
  const line = isRecord(span) && typeof span["line"] === "number" ? `:${span["line"]}` : "";
  return [rule, diagnostic["filename"], `${diagnostic["filename"]}${line}`];
}

// The oxlint a folder runs, the folder, and the files its lint leaves out.
type Linter = { bin: string; dir: string; ignore: string[] };

// One place past its measure's target, with its size.
type Found = { measure: Measure; file: string; where: string; value: number };

// The version of the oxlint at `bin`, which a message it wrote that can't be read names.
const versionOf = (bin: string): string =>
  String(
    valueIn(JSON.parse(readFileSync(join(dirname(bin), "..", "package.json"), "utf8")), "version"),
  );

// A place's size, read from its diagnostic with its measure's grammar, or a throw naming the place
// where it can't be.
function sizeOf(measure: Measure, diagnostic: unknown, where: string, bin: string): number {
  if (!measure.sized) {
    if (String(valueIn(diagnostic, "message")) === measure.says.message) return 1;
    throw new Error(
      `oxlint ${versionOf(bin)} wrote a ${measure.rule} message at ${where} that isn't craftz's: ${JSON.stringify(valueIn(diagnostic, "message"))}`,
    );
  }
  const message = slotsOf(measure.says.message, String(valueIn(diagnostic, "message")));
  const help = measure.says.help
    ? slotsOf(measure.says.help, String(valueIn(diagnostic, "help")))
    : {};
  const value = message?.["value"];
  const max = (measure.says.help ? help : message)?.["max"];
  if (typeof value !== "number" || max !== measure.target)
    throw new Error(
      `oxlint ${versionOf(bin)} wrote a ${measure.rule} message at ${where} that craftz's grammar doesn't read: ${JSON.stringify(valueIn(diagnostic, "message"))}`,
    );
  return value;
}

// Each place oxlint finds past a measure's target, with its size.
function linted({ bin, dir, ignore }: Linter): Found[] {
  const config = {
    plugins: [...new Set(MEASURES.flatMap((it) => (it.plugin ? [it.plugin] : [])))],
    // Oxlint runs its correctness rules unless told not to, and only the measures are read.
    categories: { correctness: "off" },
    rules: Object.fromEntries(MEASURES.map(configured)),
  };
  const folder = temporary("craftz-health-");
  try {
    const file = join(folder, "oxlint.json");
    writeFileSync(file, JSON.stringify(config));
    // Installed packages aren't the repository's code, even where no `.gitignore` says so.
    const ignored = ["**/node_modules/**", ...ignore].flatMap((it) => ["--ignore-pattern", it]);
    const args = ["-c", file, "--format", "json", "--no-error-on-unmatched-pattern", ...ignored];
    const run = spawnSync(bin, [...args, "."], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28 });
    if (run.error) throw run.error;
    const out: unknown = JSON.parse(run.stdout);
    const diagnostics = isRecord(out) ? out["diagnostics"] : undefined;
    if (!Array.isArray(diagnostics)) throw new Error("oxlint wrote no diagnostics");
    return diagnostics.flatMap((diagnostic: unknown) => {
      const [rule, found, where] = place(diagnostic);
      const measure = MEASURES.find((it) => it.rule === rule);
      if (!measure) throw new Error(`oxlint ran a rule craftz didn't ask for: ${rule}`);
      if (!measure.tests && isTest(found)) return [];
      const value = sizeOf(measure, diagnostic, where, bin);
      return [{ measure, file: found, where, value }];
    });
  } finally {
    discard(folder);
  }
}

/**
 * The places over each band of each measure in `dir`, which oxlint finds where `vp lint` would
 * lint. `undefined` where Vite+ isn't installed, and why where the files it leaves out can't be
 * read.
 */
export function placesIn(dir: string): Places | string | undefined {
  const bin = oxlint(dir);
  if (!bin) return undefined;
  const ignore = lintIgnored(dir);
  if (typeof ignore === "string") return ignore;
  const found = linted({ bin, dir, ignore });
  return Object.fromEntries(
    MEASURES.map((measure) => {
      const sizes = found.filter((it) => it.measure === measure);
      if (!measure.sized) return [measure.name, { 0: sizes.map((it) => it.where).sort() }];
      const bands: Bands = {};
      for (let band = measure.target; ; band *= 2) {
        const over = sizes.filter((it) => it.value > band).map((it) => it.where);
        bands[band] = over.sort();
        if (!over.length) break;
      }
      return [measure.name, bands];
    }),
  );
}
