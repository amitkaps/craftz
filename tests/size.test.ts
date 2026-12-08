/** @prose
 * # The size ratchet's test
 *
 * Measures a small repository with the oxlint craftz installs, and holds what
 * [size.ts](../src/size.ts) makes of the counts. A record only goes down, and the check names each
 * place when a count goes up.
 */
import { tmp } from "./temp.ts";
import { expect, test } from "vite-plus/test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { here, type Pkg } from "../src/reference.ts";
import { RULES } from "../src/rules.ts";
import { checkFolder } from "../src/survey.ts";
import { MEASURES, NONE, lowered, recorded, sizeDrift, sizesIn } from "../src/size.ts";

// A function with `count` parameters.
const params = (name: string, count: number) =>
  `export function ${name}(${Array.from({ length: count }, (_, i) => `a${i}: number`).join(", ")}) {\n  return a0;\n}\n`;

// A folder with craftz's own packages, so its Vite+ is found as a repository's would be.
function repository(files: Record<string, string>): string {
  const dir = tmp("craftz-size-");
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
  const sizes = sizesIn(dir, ["fixtures/**"]);
  expect(sizes?.["params"]).toEqual([`src/wide.ts:1`]);
  expect(sizes?.["file"]).toEqual([`src/long.ts:301`]);
  expect(sizes?.["complexity"]).toEqual([]);
  // A folder with no code has nothing past a target.
  const empty = sizesIn(repository({}));
  expect(empty && Object.values(empty).flat()).toEqual([]);
});

test("a record only goes down, and a count over it names each place", () => {
  const sizes = {
    ...Object.fromEntries(MEASURES.map((it) => [it.name, []])),
    params: ["a.ts:1", "b.ts:2"],
  };
  const at = (params: number) => ({ ...NONE, params: { target: 4, over: params } });
  expect(sizeDrift(sizes, at(2))).toEqual([]);
  expect(sizeDrift(sizes, at(1))).toEqual([
    "has 2 functions with over 4 parameters, over the 1 recorded: a.ts:1, b.ts:2",
  ]);
  expect(sizeDrift(sizes, at(3))).toEqual([
    "has 2 functions with over 4 parameters, under the 3 recorded: `craftz fix` lowers it",
  ]);
  expect(lowered(sizes, at(3))).toEqual(at(2));
  expect(lowered(sizes, at(1))).toEqual(at(1));
  expect(lowered(sizes, {})).toEqual(at(2));
  // A count against another target is counted again, up or down.
  const before = { ...at(1), params: { target: 5, over: 1 } };
  expect(sizeDrift(sizes, before)).toEqual([
    "records params against a target of 5, not 4: `craftz fix` records it again",
  ]);
  expect(lowered(sizes, before)).toEqual(at(2));
  // What isn't a measure's target and count is named, so a typo doesn't pass unread.
  expect(recorded(at(2))).toEqual(at(2));
  expect(recorded({ param: { target: 4, over: 1 } })).toBe("craftz.size.param isn't a measure");
  expect(recorded({ params: 1 })).toBe("craftz.size.params isn't a target and a count over it");
  expect(recorded({ params: { target: 4, over: -1 } })).toBe(
    "craftz.size.params isn't a target and a count over it",
  );
  expect(recorded([])).toBe("craftz.size isn't an object of measures");
});

test("tools-size checks a folder, and its fix records the counts", async () => {
  const pkg = { name: "x", devDependencies: { "vite-plus": "1" } };
  const dir = repository({
    "package.json": JSON.stringify(pkg),
    "vite.config.ts": 'export default { lint: { ignorePatterns: ["fixtures/**"] } };\n',
    "src/wide.ts": params("wide", 5),
    "fixtures/wide.ts": params("ignored", 6),
  });
  const size = async () =>
    (await checkFolder(dir)).findings.find((it) => it.rule === "tools-size")?.drift;
  expect(await size()).toHaveLength(MEASURES.length);
  const fix = RULES.find((r) => r.id === "tools-size")?.fix;
  if (fix?.in === "files") fix.apply(dir, here);
  const read = () => (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg).craftz;
  expect(read()?.size).toMatchObject({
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
  expect(read()?.size).toMatchObject({ params: { target: 4, over: 1 } });
});
