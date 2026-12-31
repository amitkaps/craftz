/** @prose
 * # The code health test
 *
 * Measures a small repository with the oxlint craftz installs, and holds what
 * [health.ts](../src/health.ts) makes of the counts. A record only goes down, and the check names each
 * place when a count goes up.
 */
import { tmp } from "./temp.ts";
import { expect, test } from "vite-plus/test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { departuresAt, setDepartures } from "../src/departures.ts";
import type { Departures } from "../src/types.ts";
import { here } from "../src/reference.ts";
import { RULES } from "../src/rules.ts";
import { checkFolder } from "../src/survey.ts";
import { MEASURES, lintIgnored, placesIn } from "../src/health.ts";
import { NONE, lowered, recorded, healthDrift, type Recorded } from "../src/record.ts";

// A function with `count` parameters.
const params = (name: string, count: number) =>
  `export function ${name}(${Array.from({ length: count }, (_, i) => `a${i}: number`).join(", ")}) {\n  return a0;\n}\n`;

// A folder with craftz's own packages, so its Vite+ is found as a repository's would be.
function repository(files: Record<string, string>): string {
  const dir = tmp("craftz-health-");
  symlinkSync(join(here, "..", "node_modules"), join(dir, "node_modules"));
  writeFileSync(join(dir, ".gitignore"), "node_modules\n");
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return dir;
}

const long = (lines: number) =>
  Array.from({ length: lines }, (_, i) => `export const v${i} = ${i};`).join("\n");

// Each way to write a function, with `params` and `body` in it, as oxlint names each differently.
const forms = (params: string, body: string): string =>
  [
    `export function f(${params}) {\n${body}\n}`,
    `export async function g(${params}) {\n${body}\n}`,
    `export const h = (${params}) => {\n${body}\n};`,
    `export const i = function named(${params}) {\n${body}\n};`,
    `export const o = {\n  m(${params}) {\n${body}\n  },\n};`,
    `export class C {\n  m(${params}) {\n${body}\n  }\n  static s(${params}) {\n${body}\n  }\n}`,
    `export default function (${params}) {\n${body}\n}`,
  ].join("\n");
const FORMS = 8;

const lines = (count: number, line: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => line(i)).join("\n");

// Oxlint says a place's size only in its message, so each measure's grammar is held to every
// message the installed oxlint writes for it. A patch that rewords one fails here first.
test("each measure's grammar reads oxlint's message for every way to write a function", () => {
  const nine =
    "a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, k: number";
  const dir = repository({
    // 9 parameters, so each place is past 8 and not past 16.
    "src/params.ts": forms(nine, "  return a;"),
    "src/complexity.ts": forms(
      "a: number",
      `  let x = 0;\n${lines(41, (i) => `  if (a > ${i}) x += 1;`)}\n  return x;`,
    ),
    "src/functionLoc.ts": forms(
      "a: number",
      `  let x = a;\n${lines(101, () => "  x += 1;")}\n  return x;`,
    ),
    "src/depth.ts": forms(
      "a: number",
      `${"  if (a) {\n".repeat(5)}  return a;\n${"  }\n".repeat(5)}  return 0;`,
    ),
    "src/fileLoc.ts": long(1201),
    // 21 modules, each way a binding imports one. A file is one place, so it counts once.
    "src/fileImports.ts": lines(
      21,
      (i) =>
        [
          `import { v${i} } from "./m${i}.ts";`,
          `import type { T${i} } from "./m${i}.ts";`,
          `import * as n${i} from "./m${i}.ts";`,
        ][i % 3]!,
    ),
  });
  const places = placesIn(dir);
  if (typeof places !== "object") throw new Error(`no places: ${places}`);
  const at = (name: string, band: number) =>
    (places[name]?.[band] ?? []).filter((it) => it.startsWith(`src/${name}.ts:`)).length;
  expect([at("params", 4), at("params", 8), at("params", 16)]).toEqual([FORMS, FORMS, 0]);
  expect([at("complexity", 40), at("complexity", 80)]).toEqual([FORMS, 0]);
  expect([at("functionLoc", 100), at("functionLoc", 200)]).toEqual([FORMS, 0]);
  expect([at("depth", 4), at("depth", 8)]).toEqual([FORMS, 0]);
  expect([at("fileLoc", 1200), at("fileLoc", 2400)]).toEqual([1, 0]);
  expect([at("fileImports", 20), at("fileImports", 40)]).toEqual([1, 0]);
});

// Oxlint's own default leaves out an import of types alone, which binds a module to its maker as
// much as a value does, so the count takes it in.
test("each import that closes a cycle counts, a type's import too", () => {
  const dir = repository({
    "src/a.ts": 'import { b } from "./b.ts";\nexport const a = () => b;\n',
    "src/b.ts": 'import { a } from "./a.ts";\nexport const b = () => a;\n',
    "src/shape.ts":
      'import type { Made } from "./maker.ts";\nexport type Shape = { made: Made };\n',
    "src/maker.ts":
      'import type { Shape } from "./shape.ts";\nexport type Made = { shape?: Shape };\n',
    "src/leaf.ts": 'import { a } from "./a.ts";\nexport const leaf = a;\n',
  });
  const places = placesIn(dir);
  if (typeof places !== "object") throw new Error(`no places: ${places}`);
  // A count has no size, so it has one band, at 0, and a place is each import in a cycle.
  expect(places["cycleImports"]).toEqual({
    0: ["src/a.ts:1", "src/b.ts:1", "src/maker.ts:1", "src/shape.ts:1"],
  });
});

test("oxlint finds the places over each band, and a test may be long but not tangled", () => {
  const longFunction = `export function long(a: number) {\n${lines(51, () => "  a += 1;")}\n  return a;\n}\n`;
  const dir = repository({
    "src/long-function.ts": longFunction,
    "tests/long-function.test.ts": longFunction,
    // Its parameters count in a test too, as its complexity and nesting do.
    "tests/wide.test.ts": params("wide", 5),
    "src/wide.ts": params("wide", 5) + params("fits", 4) + params("wider", 9),
    "src/long.ts": long(301),
    "tests/long.test.ts": long(301),
    // A helper in a `test/` folder is a test's too, as markz keeps its tests.
    "test/harness/long.ts": long(301),
    "src/wide-imports.ts": lines(11, (i) => `import { v${i} } from "./m${i}.ts";`),
    "tests/wide-imports.test.ts": lines(11, (i) => `import { v${i} } from "./m${i}.ts";`),
    "fixtures/wide.ts": params("ignored", 6),
    "vite.config.ts": 'export default { lint: { ignorePatterns: ["fixtures/**"] } };\n',
  });
  const places = placesIn(dir);
  if (typeof places !== "object") throw new Error(`no places: ${places}`);
  // The bands double from the target, and stop at the first with nothing over it.
  expect(places["params"]).toEqual({
    4: ["src/wide.ts:1", "src/wide.ts:7", "tests/wide.test.ts:1"],
    8: ["src/wide.ts:7"],
    16: [],
  });
  expect(places["functionLoc"]).toEqual({ 50: ["src/long-function.ts:1"], 100: [] });
  expect(places["fileLoc"]).toEqual({ 300: ["src/long.ts:301"], 600: [] });
  expect(places["fileImports"]).toEqual({ 10: ["src/wide-imports.ts:11"], 20: [] });
  expect(places["complexity"]).toEqual({ 20: [] });
  // A folder with no code has nothing over a target.
  const empty = placesIn(repository({}));
  expect(typeof empty === "object" && Object.values(empty)).toEqual(
    MEASURES.map((it) => ({ [it.target]: [] })),
  );
});

// A list the config writes whole is read from the file, and each other read is a Node process
// that loads Vite+, three in all. That's over a second alone, and beside `vp check` and the other
// tests in verify it passed Vitest's 5 seconds. So its limit is set for what it does, as the code
// health test's is.
test(
  "the files the lint leaves out are read as Vite+ reads the config, however it's written",
  {
    timeout: 15_000,
  },
  () => {
    const written = repository({
      "vite.config.ts":
        'const left = ["fixtures/**"];\nexport default { lint: { ignorePatterns: [...left, "public/**"] } };\n',
    });
    expect(lintIgnored(written)).toEqual(["fixtures/**", "public/**"]);
    expect(lintIgnored(repository({}))).toEqual([]);
    // A config function gets the mode `vp lint` passes it, so the list is the one it lints with.
    const moded = repository({
      "vite.config.ts": "export default ({ mode }) => ({ lint: { ignorePatterns: [mode] } });\n",
    });
    expect(lintIgnored(moded)).toEqual(["development"]);
    // A config that can't load fails, where only loading it can say what its lint leaves out.
    const broken = repository({
      "vite.config.ts":
        'import { left } from "./missing.ts";\nexport default { lint: { ignorePatterns: left } };\n',
    });
    expect(lintIgnored(broken)).toMatch(/^vite.config.ts can't be loaded: /);
  },
);

test("each band's count only goes down, and a count over it names each place", () => {
  const none = Object.fromEntries(MEASURES.map((it) => [it.name, { [it.target]: [] }]));
  // Two functions over 4 parameters, one of them over 8.
  const places = { ...none, params: { 4: ["a.ts:1", "b.ts:2"], 8: ["b.ts:2"], 16: [] } };
  const at = (over: Record<number, number>) => ({ ...NONE, params: { target: 4, over } });
  expect(healthDrift(places, at({ 4: 2, 8: 1 }))).toEqual([]);
  // A place that grows into the next band fails, though the count over the target holds.
  expect(healthDrift(places, at({ 4: 2 }))).toEqual([
    "has 1 functions with over 8 parameters, over the 0 recorded: b.ts:2",
  ]);
  expect(healthDrift(places, at({ 4: 3, 8: 1 }))).toEqual([
    "has 2 functions with over 4 parameters, under the 3 recorded: `craftz fix` lowers it",
  ]);
  expect(lowered(places, at({ 4: 3, 8: 2, 16: 1 }))).toEqual(at({ 4: 2, 8: 1 }));
  // The fix never raises a band, so a place grown into one stays failed.
  expect(lowered(places, at({ 4: 2 }))).toEqual(at({ 4: 2 }));
  expect(lowered(places, {})).toEqual(at({ 4: 2, 8: 1 }));
  // A count against another target is counted again, up or down.
  const before = { ...at({ 4: 1 }), params: { target: 5, over: { 5: 1 } } };
  expect(healthDrift(places, before)).toEqual([
    "records params against a target of 5, not 4: `craftz fix` records it again",
  ]);
  expect(lowered(places, before)).toEqual(at({ 4: 2, 8: 1 }));
  // A record from before the bands keeps its count over the target, and the fix counts the rest.
  const unbanded = { ...NONE, params: { target: 4, over: 1 } };
  expect(healthDrift(places, recorded(unbanded) as Recorded)).toEqual([
    "records params as one count, not one for each doubling of 4: `craftz fix` records them",
  ]);
  expect(lowered(places, recorded(unbanded) as Recorded)).toEqual(at({ 4: 1, 8: 1 }));
  // What isn't a measure's target and counts is named, so a typo doesn't pass unread.
  expect(recorded(at({ 4: 2, 8: 1 }))).toEqual(at({ 4: 2, 8: 1 }));
  expect(recorded({ param: { target: 4, over: { 4: 1 } } })).toBe(
    "codeHealth.param isn't a measure",
  );
  const shape = "codeHealth.params isn't a target and a count over each band";
  expect(recorded({ params: 1 })).toBe(shape);
  expect(recorded({ params: { target: 4, over: { 4: -1 } } })).toBe(shape);
  expect(recorded({ params: { target: 4, over: { 6: 1 } } })).toBe(
    "codeHealth.params counts over 6, which isn't 4 or a doubling of it",
  );
  expect(recorded([])).toBe("codeHealth isn't an object of measures");
  // A count with no size is recorded at a target of 0, its one band, and a size can't be.
  const cycles = { cycleImports: { target: 0, over: { 0: 2 } } };
  expect(recorded(cycles)).toEqual(cycles);
  expect(recorded({ cycleImports: { target: 0, over: { 1: 2 } } })).toBe(
    "codeHealth.cycleImports counts over 1, which isn't its one band, 0",
  );
  expect(recorded({ params: { target: 0, over: { 0: 1 } } })).toBe(shape);
  const cyclic = { ...none, cycleImports: { 0: ["a.ts:1", "b.ts:1", "c.ts:4"] } };
  expect(healthDrift(cyclic, { ...NONE, ...cycles })).toEqual([
    "has 3 imports in a cycle, over the 2 recorded: a.ts:1, b.ts:1, c.ts:4",
  ]);
});

// The check runs oxlint three times and the fix twice. Each run has the 2 seconds
// [`tools-code-health`](../docs/rules.md#tools-code-health) allows the largest repository, so
// the test has 10, where Vitest's 5 failed it on a busy machine. Alone it takes under one.
test(
  "tools-code-health checks a folder, and its fix records the counts",
  { timeout: 10_000 },
  async () => {
    const pkg = { name: "x", devDependencies: { "vite-plus": "1" } };
    const dir = repository({
      "package.json": JSON.stringify(pkg),
      "vite.config.ts": 'export default { lint: { ignorePatterns: ["fixtures/**"] } };\n',
      "src/wide.ts": params("wide", 5),
      "fixtures/wide.ts": params("ignored", 6),
    });
    const size = async () =>
      (await checkFolder(dir)).findings.find((it) => it.rule === "tools-code-health")?.drift;
    expect(await size()).toHaveLength(MEASURES.length);
    const fix = RULES.find((r) => r.id === "tools-code-health")?.fix;
    if (fix?.in === "files") fix.apply(dir, here);
    const read = () => departuresAt(dir) as Departures;
    expect(read().codeHealth).toMatchObject({
      params: { target: 4, over: { 4: 1 } },
      complexity: { target: 20, over: { 20: 0 } },
    });
    expect(await size()).toEqual([]);
    // The wide function growing past 8 parameters fails the check, though nothing new is over 4,
    // and the fix leaves the record where it was.
    writeFileSync(join(dir, "src/wide.ts"), params("wide", 9));
    expect(await size()).toEqual([
      "has 1 functions with over 8 parameters, over the 0 recorded: src/wide.ts:1",
    ]);
    if (fix?.in === "files") fix.apply(dir, here);
    expect(read().codeHealth).toMatchObject({ params: { target: 4, over: { 4: 1 } } });
  },
);

test("lowering a band to none takes it out of the file, so the check passes after the fix", () => {
  const dir = tmp("craftz-lowered-");
  const file = join(dir, "craftz.config.ts");
  const line = (over: string) =>
    `export default {\n  hold: { "tools-test": "why" },\n  codeHealth: {\n    params: { target: 4, over: { ${over} } },\n  },\n};\n`;
  const over = { 4: 3, 8: 1 };
  writeFileSync(file, line("4: 4, 8: 2, 16: 1"));
  setDepartures(dir, { codeHealth: { params: { target: 4, over } } });
  expect(readFileSync(file, "utf8")).toBe(line("4: 3, 8: 1"));
  // A band in the middle goes too, and what isn't the record stays.
  writeFileSync(file, line("4: 4, 8: 2, 16: 1"));
  setDepartures(dir, { codeHealth: { params: { target: 4, over: { 4: 3, 16: 1 } } } });
  expect(readFileSync(file, "utf8")).toBe(line("4: 3, 16: 1"));
});
