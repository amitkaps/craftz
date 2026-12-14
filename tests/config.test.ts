/** @prose
 * # Reading a config's test
 *
 * Holds [config.ts](../src/config.ts) to reading a value by where it sits in the config. A key
 * in a comment, or under another key, isn't the one asked for, and a value the config works out
 * reads as `undefined`, since nothing is run.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { tmp } from "./temp.ts";
import { exported, jsonc, valueAt, writtenStrings } from "../src/config.ts";
import { allOf, allRuns, uncached, withCached, withValues, withVerify } from "../src/edit.ts";

const VITE = `import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [sveltekit(), craftz({ browser: true })],
  // fmt: { proseWrap: "never" },
  test: { fmt: { proseWrap: "never" } },
  build: { target: ["chrome120", "node26"], minify: !dev },
  "lint": { options: { typeAware: true, ...rest } },
  run: { tasks: { all: { command: "true", dependsOn: ["check", "test"] } } },
})
`;

test("a value is read where it sits, and only when it's written out", () => {
  expect(valueAt(VITE, ["fmt"])).toBeUndefined();
  expect(valueAt(VITE, ["test", "fmt", "proseWrap"])).toBe("never");
  expect(valueAt(VITE, ["build"])).toEqual({ target: ["chrome120", "node26"] });
  expect(valueAt(VITE, ["build", "minify"])).toBeUndefined();
  expect(valueAt(VITE, ["lint", "options"])).toEqual({ typeAware: true });
  expect(allOf(VITE)).toEqual(["check", "test"]);
});

test("a task that runs a script stands for it in `all`", () => {
  const vite = `export default { run: { tasks: {
    built: { command: "pnpm run build", dependsOn: ["check"] },
    all: { command: "true", dependsOn: ["check", "built"] },
  } } }`;
  expect(allRuns(vite)).toEqual(["check", "build"]);
});

test("a config that doesn't parse, or exports no object, reads as nothing", () => {
  expect(exported("export default defineConfig({ fmt: }")).toBeUndefined();
  expect(exported("export default defineConfig(() => ({}))")).toBeUndefined();
  expect(exported("export default site({})")).toBeDefined();
  expect(jsonc(`{\n  // A comment.\n  "include": ["src",],\n}`)).toEqual({ include: ["src"] });
  expect(jsonc("{ not json")).toBeUndefined();
});

test("the run block goes after the last key, with the comma it needs", () => {
  const block = `

  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
      checked: { command: "pnpm run check", cache: { env: ["CRAFTZ_PACKED"] } },
      all: { command: "true", cache: false, dependsOn: ["checked"] },
    },
  },`;
  const bare = `export default defineConfig({\n  test: {}\n});\n`;
  expect(withVerify(bare, ["check"])).toBe(
    `export default defineConfig({\n  test: {},${block}\n});\n`,
  );
  expect(withVerify(VITE, ["check"])).toBe(VITE);
});

test("a checked task cached its own way keeps its cache, and gains the variable a candidate sets", () => {
  const own = `export default defineConfig({
  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
      all: { command: "true", cache: false, dependsOn: ["checked"] },
      checked: { command: "pnpm run check", cache: { input: ["src/**"], env: ["CI"] } },
    },
  },
});
`;
  expect(uncached(own, ["check"])).toEqual([
    [
      ["run", "tasks", "checked", "cache", "env"],
      ["CI", "CRAFTZ_PACKED"],
    ],
  ]);
  const fixed = withCached(own, ["check"]);
  expect(valueAt(fixed, ["run", "tasks", "checked", "cache"])).toEqual({
    input: ["src/**"],
    env: ["CI", "CRAFTZ_PACKED"],
  });
  expect(uncached(fixed, ["check"])).toEqual([]);
  // An uncached task gets every variable, so it needs none named.
  const off = own.replace(`cache: { input: ["src/**"], env: ["CI"] }`, "cache: false");
  expect(uncached(off, ["check"])).toEqual([]);
});

test("a value is set through a literal in its way, and never through what the config works out", () => {
  const record =
    "export default { codeHealth: { params: { target: 4, over: 1 } }, built: { over: count } };\n";
  const banded = withValues(record, { codeHealth: { params: { over: { 4: 1, 8: 1 } } } });
  expect(valueAt(banded, ["codeHealth", "params"])).toEqual({ target: 4, over: { 4: 1, 8: 1 } });
  // A number as a key is found by its string, so setting it again changes it in place.
  const again = withValues(banded, { codeHealth: { params: { over: { 4: 0, 8: 1 } } } });
  expect(valueAt(again, ["codeHealth", "params"])).toEqual({ target: 4, over: { 4: 0, 8: 1 } });
  expect(again.match(/4: /g)).toHaveLength(1);
  expect(withValues(record, { built: { over: { 4: 1 } } })).toBe(record);
});

test("a list of strings is read where the file writes it whole, and nowhere else", () => {
  const read = (body: string, head = "") =>
    writtenStrings(`${head}\nexport default defineConfig({ ${body} });`, [
      "lint",
      "ignorePatterns",
    ]);
  expect(read(`lint: { ignorePatterns: ["dist/**"] }`)).toEqual(["dist/**"]);
  expect(read(`lint: { ignorePatterns: ignored }`, `const ignored = ["a/**"] as const;`)).toEqual([
    "a/**",
  ]);
  expect(
    read(`lint: { ignorePatterns: [...a, ...b, "c"] }`, `const a = ["a"];\nconst b = ["b"];`),
  ).toEqual(["a", "b", "c"]);
  expect(read(`fmt: {}`)).toEqual([]);
  expect(read(`lint: { rules: {} }`)).toEqual([]);
  // Only loading the config can say what these hold.
  expect(read(`lint: { ignorePatterns: GENERATED }`, `import { GENERATED } from "./x.ts";`)).toBe(
    undefined,
  );
  expect(
    read(`lint: { ignorePatterns: ignored }`, `const ignored = ["a"];\nignored.push("b");`),
  ).toBe(undefined);
  expect(read(`...base, lint: { ignorePatterns: [] }`)).toBe(undefined);
  expect(read(`lint: { ...base }`)).toBe(undefined);
  expect(read(`["lint"]: { ignorePatterns: [] }`)).toBe(undefined);
  expect(read(`lint: { ignorePatterns: ["a", 1] }`)).toBe(undefined);
  expect(read(`lint: { ignorePatterns: [\`\${x}/**\`] }`)).toBe(undefined);
});

test("a list imported by name from a file beside the config is read in that file", () => {
  const dir = tmp("craftz-written-");
  const config = join(dir, "vite.config.ts");
  const read = (lists: string, body: string) => {
    writeFileSync(join(dir, "lists.ts"), lists);
    return writtenStrings(
      `import { GENERATED as left } from "./lists.ts";\nexport default { lint: { ignorePatterns: ${body} } };`,
      ["lint", "ignorePatterns"],
      config,
    );
  };
  expect(read(`export const GENERATED = ["build/**"];`, '[...left, "a"]')).toEqual([
    "build/**",
    "a",
  ]);
  // The exported list may itself be made of that file's own lists.
  expect(read(`const base = ["x"];\nexport const GENERATED = [...base, "y"];`, "left")).toEqual([
    "x",
    "y",
  ]);
  // Only loading can say what these hold.
  expect(read(`export let GENERATED = ["a"];`, "left")).toBe(undefined);
  expect(read(`export const GENERATED = ["a"];\nGENERATED.push("b");`, "left")).toBe(undefined);
  expect(read(`export const GENERATED = make();`, "left")).toBe(undefined);
  expect(read(`export const OTHER = ["a"];`, "left")).toBe(undefined);
  // Without the file it was read from, an import can't be followed.
  expect(
    writtenStrings(
      `import { left } from "./lists.ts";\nexport default { lint: { ignorePatterns: left } };`,
      ["lint", "ignorePatterns"],
    ),
  ).toBe(undefined);
});
