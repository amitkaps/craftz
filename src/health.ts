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
 * oxlint Vite+ installs, without types, once, and reads each place's size from its message.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { writtenStrings } from "./config.ts";
import { slotsOf } from "./messages.ts";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { discard, temporary } from "./temp.ts";

/** One of the measures, by its name in the record, and the oxlint rule that finds it. */
type Measure = {
  name: string;
  rule: string;
  target: number;
  // What a place past a band is, as a count of them reads, like "3 functions over 50 lines".
  words: (band: number) => string;
  // Whether a test file counts. A long test file costs less than a long source file.
  tests: boolean;
  // The grammar of oxlint's message for a place, as [messages.ts](messages.ts) reads it, with the
  // place's size as `value` and the rule's limit as `max`. One rule says its limit in `help`.
  says: { message: string; help?: string };
};

// Lines count code only, so a comment that explains the code doesn't count against it.
const CODE = { skipBlankLines: true, skipComments: true };

/** The measures and their targets. A place is past a target when it's over it. */
export const MEASURES: Measure[] = [
  {
    name: "complexity",
    rule: "complexity",
    target: 20,
    words: (band) => `functions with a complexity over ${band}`,
    tests: true,
    says: { message: "{name} has a complexity of {value}. Maximum allowed is {max}." },
  },
  {
    name: "functionLoc",
    rule: "max-lines-per-function",
    target: 50,
    words: (band) => `functions over ${band} lines`,
    tests: true,
    says: { message: "{name} has too many lines ({value}). Maximum allowed is {max}." },
  },
  {
    name: "depth",
    rule: "max-depth",
    target: 4,
    words: (band) => `blocks nested over ${band} deep`,
    tests: true,
    says: { message: "Blocks are nested too deeply ({value}). Maximum allowed is {max}." },
  },
  {
    name: "params",
    rule: "max-params",
    target: 4,
    words: (band) => `functions with over ${band} parameters`,
    tests: true,
    says: { message: "{name} has too many parameters ({value}). Maximum allowed is {max}." },
  },
  {
    name: "fileLoc",
    rule: "max-lines",
    target: 300,
    words: (band) => `source files over ${band} lines`,
    tests: false,
    says: { message: "File has too many lines ({value}).", help: "Maximum allowed is {max}." },
  },
];

const options = (measure: Measure, max: number) =>
  measure.rule.startsWith("max-lines") ? { max, ...CODE } : { max };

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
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
      `oxlint can't parse ${diagnostic["filename"]}: ${String(diagnostic["message"])}`,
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
    (
      JSON.parse(readFileSync(join(dirname(bin), "..", "package.json"), "utf8")) as {
        version?: unknown;
      }
    ).version,
  );

// A place's size, read from its diagnostic with its measure's grammar, or a throw naming the place
// where it can't be.
function sizeOf(
  measure: Measure,
  diagnostic: Record<string, unknown>,
  where: string,
  bin: string,
): number {
  const message = slotsOf(measure.says.message, String(diagnostic["message"]));
  const help = measure.says.help ? slotsOf(measure.says.help, String(diagnostic["help"])) : {};
  const value = message?.["value"];
  const max = (measure.says.help ? help : message)?.["max"];
  if (typeof value !== "number" || max !== measure.target)
    throw new Error(
      `oxlint ${versionOf(bin)} wrote a ${measure.rule} message at ${where} that craftz's grammar doesn't read: ${JSON.stringify(diagnostic["message"])}`,
    );
  return value;
}

// Each place oxlint finds past a measure's target, with its size.
function linted({ bin, dir, ignore }: Linter): Found[] {
  const config = {
    plugins: [],
    // Oxlint runs its correctness rules unless told not to, and only the measures are read.
    categories: { correctness: "off" },
    rules: Object.fromEntries(MEASURES.map((it) => [it.rule, ["error", options(it, it.target)]])),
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
      const value = sizeOf(measure, diagnostic as Record<string, unknown>, where, bin);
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

/** @prose
 * # The record
 *
 * `codeHealth` in `craftz.config.ts` holds each measure as its target and how many places are over
 * each band, like `functionLoc: { target: 50, over: { 50: 15, 100: 2 } }`, so the file says what
 * its numbers count. A band it doesn't list has none.
 *
 * The target is the one here, written beside the counts measured against it. A count against
 * another target says nothing about this one, so the check fails it, and the fix records new
 * counts. A record from before the bands, with one count over the target, is counted again the
 * same way. The fix never raises a band's count, so a band it hadn't measured would stay failed.
 */
export type Entry = { target: number; over: Record<number, number>; unbanded?: true };

/** What a repository records, by measure. */
export type Recorded = Record<string, Entry>;

/** A record with nothing over any target, which a new repository starts with. */
export const NONE: Recorded = Object.fromEntries(
  MEASURES.map((it) => [it.name, { target: it.target, over: { [it.target]: 0 } }]),
);

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

// Whether `band` is `target` or a doubling of it.
const isBand = (band: number, target: number): boolean => {
  let at = target;
  while (at < band) at *= 2;
  return at === band;
};

// One measure's entry, or why it isn't one.
function entryOf(name: string, entry: unknown): Entry | string {
  const shape = `codeHealth.${name} isn't a target and a count over each band`;
  if (!isRecord(entry) || !isCount(entry["target"]) || entry["target"] === 0) return shape;
  const target = entry["target"];
  const over = entry["over"];
  if (isCount(over)) return { target, over: { [target]: over }, unbanded: true };
  if (!isRecord(over)) return shape;
  const counts: Record<number, number> = {};
  for (const [band, count] of Object.entries(over)) {
    if (!isCount(count)) return shape;
    if (!isBand(Number(band), target))
      return `codeHealth.${name} counts over ${band}, which isn't ${target} or a doubling of it`;
    counts[Number(band)] = count;
  }
  return { target, over: counts };
}

/** What `codeHealth` records, or the reason it can't be read. */
export function recorded(value: unknown): Recorded | string {
  if (value === undefined) return {};
  if (!isRecord(value)) return "codeHealth isn't an object of measures";
  const entries: Recorded = {};
  for (const [name, entry] of Object.entries(value)) {
    if (!MEASURES.some((it) => it.name === name)) return `codeHealth.${name} isn't a measure`;
    const read = entryOf(name, entry);
    if (typeof read === "string") return read;
    entries[name] = read;
  }
  return entries;
}

// Each band found or recorded, lowest first.
const bandsOf = (found: Bands, was: Entry): number[] =>
  [...new Set([...Object.keys(found), ...Object.keys(was.over)].map(Number))].sort((a, b) => a - b);

/** Where each count differs from the record, in words, which is nothing when none does. */
export function healthDrift(places: Places, record: Recorded): string[] {
  return MEASURES.flatMap(({ name, target, words }) => {
    const found = places[name] ?? {};
    const was = record[name];
    if (was === undefined) {
      const count = found[target]?.length ?? 0;
      return [`records no count of ${words(target)}, which is ${count}: \`craftz fix\` records it`];
    }
    if (was.target !== target)
      return [
        `records ${name} against a target of ${was.target}, not ${target}: \`craftz fix\` records it again`,
      ];
    if (was.unbanded)
      return [
        `records ${name} as one count, not one for each doubling of ${target}: \`craftz fix\` records them`,
      ];
    return bandsOf(found, was).flatMap((band) => {
      const now = found[band] ?? [];
      const then = was.over[band] ?? 0;
      if (now.length > then)
        return [`has ${now.length} ${words(band)}, over the ${then} recorded: ${now.join(", ")}`];
      if (now.length < then)
        return [
          `has ${now.length} ${words(band)}, under the ${then} recorded: \`craftz fix\` lowers it`,
        ];
      return [];
    });
  });
}

/** The record with each count that's missing, measured against another target or gone down set
 *  to what's found. A count that went up stays, since a fix never raises it. A band past the
 *  target with none isn't written. */
export const lowered = (places: Places, record: Recorded): Recorded =>
  Object.fromEntries(
    MEASURES.map(({ name, target }) => {
      const found = places[name] ?? {};
      const was = record[name];
      const kept = was && was.target === target ? was : undefined;
      const over: Record<number, number> = {};
      for (const band of bandsOf(found, kept ?? { target, over: {} })) {
        const now = found[band]?.length ?? 0;
        // A record from before the bands counted only the target's band, so the others are new.
        const then = kept && !(kept.unbanded && band !== target) ? (kept.over[band] ?? 0) : now;
        const count = Math.min(now, then);
        if (count || band === target) over[band] = count;
      }
      return [name, { target, over }];
    }),
  );
