/** @prose
 * # The code health test
 *
 * Measures a small repository with the oxlint craftz installs, and holds what
 * [health.ts](../src/health.ts) makes of the counts. A record only goes down, and the check names each
 * place when a count goes up.
 */
import { tmp } from "./temp.ts";
import { expect, test } from "vite-plus/test";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Departures, departuresAt } from "../src/departures.ts";
import { here } from "../src/reference.ts";
import { RULES } from "../src/rules.ts";
import { checkFolder } from "../src/survey.ts";
import { MEASURES, NONE, lowered, recorded, healthDrift, placesIn } from "../src/health.ts";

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

test("oxlint finds the places past each target, and a test file may be long", () => {
  const dir = repository({
    "src/wide.ts": params("wide", 5) + params("fits", 4),
    "src/long.ts": long(301),
    "tests/long.test.ts": long(301),
    "fixtures/wide.ts": params("ignored", 6),
  });
  const places = placesIn(dir, ["fixtures/**"]);
  expect(places?.["params"]).toEqual([`src/wide.ts:1`]);
  expect(places?.["fileLoc"]).toEqual([`src/long.ts:301`]);
  expect(places?.["complexity"]).toEqual([]);
  // A folder with no code has nothing past a target.
  const empty = placesIn(repository({}));
  expect(empty && Object.values(empty).flat()).toEqual([]);
});

test("a record only goes down, and a count over it names each place", () => {
  const places = {
    ...Object.fromEntries(MEASURES.map((it) => [it.name, []])),
    params: ["a.ts:1", "b.ts:2"],
  };
  const at = (params: number) => ({ ...NONE, params: { target: 4, over: params } });
  expect(healthDrift(places, at(2))).toEqual([]);
  expect(healthDrift(places, at(1))).toEqual([
    "has 2 functions with over 4 parameters, over the 1 recorded: a.ts:1, b.ts:2",
  ]);
  expect(healthDrift(places, at(3))).toEqual([
    "has 2 functions with over 4 parameters, under the 3 recorded: `craftz fix` lowers it",
  ]);
  expect(lowered(places, at(3))).toEqual(at(2));
  expect(lowered(places, at(1))).toEqual(at(1));
  expect(lowered(places, {})).toEqual(at(2));
  // A count against another target is counted again, up or down.
  const before = { ...at(1), params: { target: 5, over: 1 } };
  expect(healthDrift(places, before)).toEqual([
    "records params against a target of 5, not 4: `craftz fix` records it again",
  ]);
  expect(lowered(places, before)).toEqual(at(2));
  // What isn't a measure's target and count is named, so a typo doesn't pass unread.
  expect(recorded(at(2))).toEqual(at(2));
  expect(recorded({ param: { target: 4, over: 1 } })).toBe("codeHealth.param isn't a measure");
  expect(recorded({ params: 1 })).toBe("codeHealth.params isn't a target and a count over it");
  expect(recorded({ params: { target: 4, over: -1 } })).toBe(
    "codeHealth.params isn't a target and a count over it",
  );
  expect(recorded([])).toBe("codeHealth isn't an object of measures");
});

test("tools-code-health checks a folder, and its fix records the counts", async () => {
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
    params: { target: 4, over: 1 },
    complexity: { target: 20, over: 0 },
  });
  expect(await size()).toEqual([]);
  // A second wide function fails the check, and the fix leaves the record where it was.
  writeFileSync(join(dir, "src/wider.ts"), params("wider", 6));
  expect(await size()).toEqual([
    "has 2 functions with over 4 parameters, over the 1 recorded: src/wide.ts:1, src/wider.ts:1",
  ]);
  if (fix?.in === "files") fix.apply(dir, here);
  expect(read().codeHealth).toMatchObject({ params: { target: 4, over: 1 } });
});

test("tools-code-health fails a lint.ignorePatterns worked out in code, rather than measure past it", async () => {
  const dir = repository({
    "package.json": JSON.stringify({ name: "x", devDependencies: { "vite-plus": "1" } }),
    "vite.config.ts":
      'const left = ["fixtures/**"];\nexport default { lint: { ignorePatterns: left } };\n',
    "fixtures/broken.js": "export const count = (text) => text.length +;\n",
  });
  const finding = (await checkFolder(dir)).findings.find((it) => it.rule === "tools-code-health");
  expect(finding?.drift).toEqual([
    "lint.ignorePatterns isn't a list written out, so the files it leaves out can't be told apart",
  ]);
});
