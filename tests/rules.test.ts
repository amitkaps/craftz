/** @prose
 * # The rules' test
 *
 * Holds [the rules](../docs/rules.md) and [rules.ts](../src/rules.ts) to the same ids, so a rule
 * can't be stated without a check, or checked without being stated. Every check, with an id or
 * not yet, is under one of the doc's parts.
 */
import { tmp } from "./temp.ts";
import { mapperProject } from "./mapper.ts";
import { expect, test } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { BROWSERS } from "../src/browsers.ts";
import { COMPATIBILITY_DATE } from "../src/runtime.ts";
import { valueAt } from "../src/config.ts";
import { RENAMED, RULES } from "../src/rules.ts";
import { RULED, keyed, written } from "../src/ruled.ts";
import { type FormatConfig, format } from "vite-plus/fmt";
import { partNames, parts, printed, printedPart, stated } from "../src/stated.ts";
import { CRAFTZ, type Pkg, VERSIONS, here, readPkg, standard } from "../src/reference.ts";
import { shipped } from "../src/worker.ts";
import { setsMappers, withoutKey } from "../src/edit.ts";
import { rulesetFor } from "../src/settings.ts";
import { RUN_MAPPERS } from "../src/rules/scripts.ts";
import { checks, worker } from "../src/survey.ts";
import type { Repo } from "../src/types.ts";

const checked = RULES.map((rule) => rule.id);
const statedIds = stated().map((s) => s.id);

// A Vite config with these keys.
const config = (keys: string) =>
  `import { defineConfig } from "vite-plus";\n\nexport default defineConfig({\n  ${keys}\n});\n`;

test("each rule has one id", () => {
  expect(new Set(checked).size).toBe(checked.length);
  expect(new Set(statedIds).size).toBe(statedIds.length);
});

test("the rules doc states every rule that's checked, and only those", () => {
  expect([...statedIds].sort()).toEqual([...checked].sort());
});

test("a rule is read under its part, with its links resolved, and never from an example", () => {
  const markdown =
    "## Scripts and Node\n\n### Within\n\n- [`scripts-x`]{#scripts-x}: a rule, as [the reference](../reference/README.md) has it.\n\n```md\n- [`scripts-y`]{#scripts-y}: an example.\n```\n";
  expect(stated(markdown)).toEqual([
    {
      id: "scripts-x",
      text: "a rule, as [the reference](https://craftz.amitkaps.com/reference/README.md) has it.",
      part: "Scripts and Node",
    },
  ]);
});

test("the printed doc resolves every relative link against the site", () => {
  expect(printed("See [Holds](#holds) and [the reference](../reference/README.md).\n")).toBe(
    "See [Holds](https://craftz.amitkaps.com/docs/rules.md#holds) and [the reference](https://craftz.amitkaps.com/reference/README.md).\n",
  );
  expect(printed()).not.toMatch(/\]\((?!https?:)/);
});

test("the survey runs every rule", () => {
  const names = new Set(checks().map((check) => check.name));
  expect(checked.filter((id) => !names.has(id))).toEqual([]);
});

test("every check is under a part of the rules", () => {
  const found = parts();
  for (const check of checks()) expect(found, check.name).toContain(check.group);
});

test("a part is its second-level heading", () => {
  expect(parts("## Scripts\n\n### The editor\n\n```md\n## An example\n```\n")).toEqual(["Scripts"]);
});

test("a part is read by its first word, and names Practice rather than printing it", () => {
  const doc = "## Scripts\n\nA [link](x.md).\n\n### Sub\n\n## Holds\n\nH\n\n## Practice\n\nP\n";
  const site = "https://example.com/rules.md";
  expect(printedPart("scripts", doc, site)).toBe(
    "## Scripts\n\nA [link](https://example.com/x.md).\n\n### Sub\n\nThe rules for any change are in `pnpm craftz rules practice`.\n",
  );
  expect(printedPart("PRACTICE", doc, site)).toBe("## Practice\n\nP\n");
  expect(printedPart("nope", doc, site)).toBeUndefined();
});

test("a part prints before the page's opening, and a section is read by its heading's id", () => {
  const doc =
    "# Rules\n\nOpening.\n\n## Tools\n\nT\n\n### Holds\n\nH\n\n### Next\n\nN\n\n## Practice\n\nP\n";
  const site = "https://example.com/rules.md";
  expect(printedPart("tools", doc, site)).toMatch(
    /^## Tools\n[^]*\n# Rules\n\nOpening\.\n\nThe rules for any change/,
  );
  expect(printedPart("holds", doc, site)).toBe(
    "### Holds\n\nH\n\n# Rules\n\nOpening.\n\nThe rules for any change are in `pnpm craftz rules practice`.\n",
  );
});

// An agent often reads only the top of a part, so what sits above its first rule goes unpaid for.
test("a part reaches its first rule within 80 words", () => {
  const ruled = partNames().filter((name) => name !== "practice");
  const late = ruled.flatMap((name) => {
    const text = printedPart(name) ?? "";
    const firsts = stated().map(({ id }) => text.indexOf(`\n- \`${id}\`:`));
    const first = Math.min(...firsts.filter((at) => at >= 0));
    const words = text.slice(0, first).split(/\s+/).filter(Boolean).length;
    return words > 80 ? [`${name}: ${words}`] : [];
  });
  expect(late).toEqual([]);
});

test("a printed rule's id span reads as its id", () => {
  expect(printed("- [`x-y`]{#x-y}: a rule.\n")).toBe("- `x-y`: a rule.\n");
});

test("Holds lists exactly the rules a repository can hold", () => {
  const text = printedPart("holds") ?? "";
  const line = text.split("\n").find((it) => it.startsWith("- **Holdable:**")) ?? "";
  const listed = [...line.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]);
  expect(new Set(listed)).toEqual(new Set(RULES.filter((r) => r.holdable).map((r) => r.id)));
});

test("a renamed id maps an id no rule has to a rule a repository can hold", () => {
  const ids = new Set(RULES.map((r) => r.id));
  const holdable = new Set(RULES.filter((r) => r.holdable).map((r) => r.id));
  expect(Object.keys(RENAMED).filter((old) => ids.has(old))).toEqual([]);
  expect(Object.values(RENAMED).filter((id) => !holdable.has(id))).toEqual([]);
});

test("every part of the shipped rules has its own name", () => {
  const names = partNames();
  expect(new Set(names).size).toBe(names.length);
  for (const name of names.filter((it) => it !== "practice")) {
    expect(printedPart(name), name).toMatch(/`pnpm craftz rules practice`\.\n$/);
  }
});

test("AGENTS.md names the parts the rules have, and no other", () => {
  const text = readFileSync(new URL("../reference/AGENTS.md", import.meta.url), "utf8");
  const line = text.split("\n").find((it) => it.startsWith("The parts are")) ?? "";
  const named = new Set([...line.matchAll(/`(\w+)`/g)].map((m) => m[1]));
  expect(named).toEqual(new Set(partNames().filter((it) => it !== "practice")));
});

test("only an ignored library is on a pre-release, at an exact build", () => {
  const rule = RULES.find((r) => r.id === "tools-beta");
  const drift = (deps: Record<string, string>) =>
    rule?.check({ deps, files: {} } as unknown as Repo)?.drift;
  expect(drift({ zod: "4.0.0-beta.1" })).toEqual(["zod is on a pre-release, 4.0.0-beta.1"]);
  const ignored = (reason: string, version = "0.0.9-nightly.1") =>
    rule?.check({
      deps: { gofish: version },
      files: {
        "pnpm-workspace.yaml": `update:\n  ignoreDeps:\n${reason}    - gofish\n`,
      },
    } as unknown as Repo)?.drift;
  const reason = "    # The nightly draws the mosaic.\n";
  expect(ignored(reason)).toEqual([]);
  expect(ignored(reason, "^0.0.9-nightly.1")).toEqual([
    "gofish is ^0.0.9-nightly.1, not an exact build",
  ]);
  expect(ignored("")).toEqual(["gofish is on a pre-release, 0.0.9-nightly.1"]);
  expect(drift({ zod: "^4.0.0", vite: "npm:@voidzero-dev/vite-plus-core@1.3.0" })).toBeUndefined();
  // The reference's own versions pass, as they will when Vite+ pins a tsrs pre-release again.
  expect(drift({ ...standard.dependencies, ...standard.devDependencies })).toBeUndefined();
});

// svelte-check loads tsrs from the project, so it has to be the build Vite+ type-checks with.
test("the reference's tsrs is the one Vite+ depends on", () => {
  const vite = JSON.parse(
    readFileSync(new URL("../node_modules/vite-plus/package.json", import.meta.url), "utf8"),
  ) as { dependencies: Record<string, string> };
  expect(VERSIONS["vite-plus"]).toBe(standard.devDependencies?.["vite-plus"]);
  expect(`=${VERSIONS["tsrs"]}`).toBe(vite.dependencies["tsrs"]);
});

// A plugin's peer on `vite` is matched by name, so pnpm would install Vite beside Vite+'s own.
test("pnpm's settings point every vite at the one Vite+ depends on", () => {
  const vitePlus = JSON.parse(
    readFileSync(new URL("../node_modules/vite-plus/package.json", import.meta.url), "utf8"),
  ) as { dependencies: Record<string, string> };
  const settings = parse(
    readFileSync(new URL("../reference/pnpm-workspace.yaml", import.meta.url), "utf8"),
  ) as { overrides?: Record<string, string> };
  expect(settings.overrides?.["vite"]).toBe(vitePlus.dependencies["vite"]);
});

test("no repository installs typescript, and the fix removes each build of it", () => {
  const dir = tmp("craftz-typescript-");
  const rule = RULES.find((r) => r.id === "tools-typescript");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      dependencies: { zod: "4.0.0" },
      devDependencies: { typescript: "^6.0.3", "@typescript/native": "npm:typescript@7" },
    }),
  );
  const drift = () =>
    rule?.check({
      deps: { ...readPkg(dir).dependencies, ...readPkg(dir).devDependencies },
    } as unknown as Repo)?.drift;
  expect(drift()).toEqual([
    "has typescript, which no check needs, since Vite+ type-checks with tsrs",
    "has @typescript/native, which no check needs, since Vite+ type-checks with tsrs",
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(readPkg(dir).devDependencies).toEqual({});
  expect(readPkg(dir).dependencies).toEqual({ zod: "4.0.0" });
  expect(drift()).toEqual([]);
});

test("a SvelteKit repository has the content mapper's tools, and the fix takes the variable out of its config", () => {
  const dir = tmp("craftz-svelte-check-");
  const rule = RULES.find((r) => r.id === "tools-svelte-check");
  const kit = { devDependencies: { "@sveltejs/kit": "3.5.2", tsrs: "7.0.0" } };
  writeFileSync(join(dir, "package.json"), JSON.stringify(kit));
  // craftz 0.40's file, which tsconfig.json replaces.
  writeFileSync(join(dir, "tsconfig.svelte.json"), "{}");
  // The line craftz 0.43 wrote, with its comment.
  const config = 'import { defineConfig } from "vite-plus";\n\nexport default defineConfig({});\n';
  const line = `// tsrs-lint runs the tsconfig's content mappers only when told it may (voidzero-dev/vite-plus#3476).
process.env["TSRS_LINT_RUN_EXTERNAL_CODE"] = "1";\n\n`;
  writeFileSync(join(dir, "vite.config.ts"), config.replace("export", `${line}export`));
  const repo = () => {
    const pkg = readPkg(dir);
    // As the survey reads them, a missing file as "".
    const files = Object.fromEntries(
      ["tsconfig.svelte.json", "vite.config.ts"].map((name) => [
        name,
        existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "",
      ]),
    );
    return { pkg, deps: { ...pkg.devDependencies }, files } as unknown as Repo;
  };
  expect(rule?.check(repo())?.drift).toEqual([
    "tsconfig.svelte.json is left, and tsconfig.json registers the mapper now",
    "vite.config.ts sets process.env.TSRS_LINT_RUN_EXTERNAL_CODE, which check and fix set now",
    `tsrs is 7.0.0, not ${VERSIONS["tsrs"]}`,
    `@sveltejs/ts-content-mapper is undefined, not ${VERSIONS["@sveltejs/ts-content-mapper"]}`,
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(rule?.check(repo())?.drift).toEqual([]);
  expect(existsSync(join(dir, "tsconfig.svelte.json"))).toBe(false);
  expect(readFileSync(join(dir, "vite.config.ts"), "utf8")).toBe(config);
  expect(Object.keys(readPkg(dir).devDependencies ?? {})).toEqual([
    "@sveltejs/kit",
    "@sveltejs/ts-content-mapper",
    "tsrs",
  ]);
  // A repository without SvelteKit has neither.
  expect(rule?.check({ pkg: {}, deps: {}, files: {} } as unknown as Repo)).toBeUndefined();
});

test("the variable is read where the config sets it as it loads, to 1", () => {
  const sets = (line: string) => setsMappers(`import x from "y";\n${line}\nexport default {};\n`);
  expect(sets('process.env["TSRS_LINT_RUN_EXTERNAL_CODE"] = "1";')).toBe(true);
  expect(sets('process.env.TSRS_LINT_RUN_EXTERNAL_CODE = "1";')).toBe(true);
  expect(sets('process.env.TSRS_LINT_RUN_EXTERNAL_CODE = "0";')).toBe(false);
  expect(sets('// process.env.TSRS_LINT_RUN_EXTERNAL_CODE = "1";')).toBe(false);
  expect(sets('if (x) process.env.TSRS_LINT_RUN_EXTERNAL_CODE = "1";')).toBe(false);
  expect(sets('env.TSRS_LINT_RUN_EXTERNAL_CODE = "1";')).toBe(false);
});

test("a SvelteKit tsconfig extends $app/tsconfig, adds $app/types and the mapper, and the fix writes them", () => {
  const dir = tmp("craftz-kit-tsconfig-");
  const rule = RULES.find((r) => r.id === "tools-tsconfig");
  const pkg = { devDependencies: { "@sveltejs/kit": "3.5.2" } };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  const file = join(dir, "tsconfig.json");
  const drift = () =>
    rule?.check({ pkg, files: { "tsconfig.json": readFileSync(file, "utf8") } } as unknown as Repo)
      ?.drift;
  const { compilerOptions } = JSON.parse(readFileSync(join(here, "tsconfig.json"), "utf8")) as {
    compilerOptions: Record<string, unknown>;
  };
  writeFileSync(file, JSON.stringify({ compilerOptions, include: ["src"] }));
  expect(drift()).toEqual([
    "tsconfig.json doesn't extend $app/tsconfig",
    "tsconfig.json doesn't register craftz's content mapper for .svelte files",
    'compilerOptions.types is ["node"], not ["node","$app/types"]',
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
    extends: "$app/tsconfig",
    compilerOptions: { ...compilerOptions, types: ["node", "$app/types"] },
    contentMappers: [
      {
        package: "@sveltejs/ts-content-mapper",
        include: ["src/**/*"],
        extensions: [".svelte"],
      },
    ],
    include: ["src"],
  });
  expect(drift()).toEqual([]);
});

test("a peer vite-plus is the reference's version as a floor, and the fix moves it", () => {
  const want = `^${VERSIONS["vite-plus"]}`;
  const rule = RULES.find((r) => r.id === "tools-vite-plus");
  const drift = (peer: string) =>
    rule?.check({
      pkg: { peerDependencies: { "vite-plus": peer } },
      deps: {},
      vitePlus: VERSIONS["vite-plus"],
    } as unknown as Repo)?.drift;
  expect(drift(want)).toEqual([]);
  expect(drift("^1.3.0")).toEqual([`the peer vite-plus is ^1.3.0, not ${want}`]);

  const dir = tmp("craftz-peer-");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      devDependencies: { "vite-plus": "1.0.0" },
      peerDependencies: { "vite-plus": "^1.3.0" },
    }),
  );
  if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  expect(pkg.peerDependencies?.["vite-plus"]).toBe(want);
  expect(pkg.devDependencies?.["vite-plus"]).toBe(VERSIONS["vite-plus"]);
});

test("our own package is exact and at least the reference's, and its fix only raises", () => {
  const name = "@amitkaps/markz";
  const want = VERSIONS[name] ?? "";
  const ahead = `${Number(want.split(".")[0]) + 1}.0.0`;
  const behind = "0.0.0";
  const rule = RULES.find((r) => r.id === "tools-markz");
  const drift = (value: string) =>
    rule?.check({ deps: { [name]: value } } as unknown as Repo)?.drift;
  expect(drift(want)).toEqual([]);
  expect(drift(ahead)).toEqual([]);
  expect(drift(behind)).toEqual([`${name} is ${behind}, behind ${want}`]);
  expect(drift(`^${want}`)).toEqual([`${name} is ^${want}, not an exact version`]);

  const fixed = (value: string) => {
    const dir = tmp("craftz-");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ devDependencies: { [name]: value } }),
    );
    if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
    const written = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      devDependencies: Record<string, string>;
    };
    return written.devDependencies[name];
  };
  expect(fixed(ahead)).toBe(ahead);
  expect(fixed(behind)).toBe(want);
  expect(fixed(`^${want}`)).toBe(want);
});

test("a build for browsers targets this repository's browsers", () => {
  const rule = RULES.find((r) => r.id === "tools-browsers");
  const list = BROWSERS.map((b) => `"${b}"`).join(", ");
  const drift = (keys: string, deploys = false, pkg: Pkg = { private: true }, directory?: string) =>
    rule?.check({
      pkg,
      files: { "vite.config.ts": config(keys) },
      worker: deploys ? { deploys: "app", directory } : undefined,
    } as unknown as Repo)?.drift;
  const pkg: Pkg = { engines: { node: ">=26.13.0" } };
  const browsers = `[${list}, "node26.13.0"]`;
  expect(BROWSERS.length).toBeGreaterThan(0);
  expect(drift(`pack: { platform: "node" }`, false, pkg)).toEqual([]);
  expect(drift(`pack: { entry: ["src/index.ts"] }`, false, pkg)).toEqual([
    'pack.platform isn\'t "node"',
  ]);
  expect(drift("", true, { private: true }, ".prose")).toBeUndefined();
  const node = "deps: { neverBundle: [/^node:/] }";
  expect(drift(`pack: { platform: "neutral", target: ${browsers}, ${node} }`, false, pkg)).toEqual(
    [],
  );
  // On "neutral", Node's own modules are left out of the bundle, so Rolldown doesn't warn.
  expect(drift(`pack: { platform: "neutral", target: ${browsers} }`, false, pkg)).toEqual([
    "pack.deps.neverBundle doesn't hold /^node:/",
  ]);
  // A package that targets a browser runs in browsers, and targets the list and its Node.
  expect(drift(`pack: { target: [${list}, "node26"] }`, false, pkg)).toEqual([
    'pack.platform isn\'t "neutral"',
    `pack.target is [${list}, "node26"], not ${browsers}`,
    "pack.deps.neverBundle doesn't hold /^node:/",
  ]);
  expect(drift(`pack: { platform: "node", target: ["node26"] }`, false, pkg)).toEqual([
    "pack.target is set, for a package that runs in Node",
  ]);
  expect(drift(`build: { target: [${list}] }`, true)).toEqual([]);
  expect(drift(`plugins: [sveltekit()]`, true)).toEqual(["build.target isn't set"]);
  // A target under another key, or in a comment, isn't build's.
  expect(drift(`// build: { target: [${list}] }\n  pack: { target: [${list}] }`, true)).toEqual([
    "build.target isn't set",
  ]);
  expect(drift(`build: { target: ["chrome111"] }`, true)).toEqual([
    `build.target is chrome111, not ${BROWSERS.join(" ")}`,
  ]);
});

test("a package for browsers leaves Node's own modules out, and the fix adds to its list", () => {
  const dir = tmp("craftz-neutral-");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x" }));
  const fixed = (pack: string) => {
    writeFileSync(join(dir, "vite.config.ts"), config(`pack: { ${pack} },`));
    const fix = RULES.find((r) => r.id === "tools-browsers")?.fix;
    if (fix?.in === "files") fix.apply(dir, here);
    const vite = readFileSync(join(dir, "vite.config.ts"), "utf8");
    return valueAt(vite, ["pack", "deps"]) as { neverBundle: unknown[] } | undefined;
  };
  expect(fixed('platform: "neutral"')?.neverBundle.map(String)).toEqual(["/^node:/"]);
  const kept = fixed('platform: "neutral", deps: { neverBundle: ["x"] }');
  expect(kept?.neverBundle.map(String)).toEqual(["x", "/^node:/"]);
  // A list the parser can't read whole is left as it is.
  expect(fixed('platform: "neutral", deps: { neverBundle: [names] }')).toEqual({ neverBundle: [] });
  expect(fixed('platform: "node"')).toBeUndefined();
});

test("a package writes out its publint and types, and the fixes write them in", () => {
  const dir = tmp("craftz-pack-");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", files: ["dist"] }));
  writeFileSync(
    join(dir, "vite.config.ts"),
    config('pack: {\n    entry: ["src/index.ts"],\n    dts: { generator: "tsc" },\n  },'),
  );
  const repo = () =>
    ({
      pkg: { name: "x" },
      deps: { publint: "1" },
      files: { "vite.config.ts": readFileSync(join(dir, "vite.config.ts"), "utf8") },
    }) as unknown as Repo;
  const drift = (id: string) => RULES.find((r) => r.id === id)?.check(repo())?.drift;
  expect(drift("releases-types")).toEqual(['pack.dts.generator is "tsc", not "oxc"']);
  expect(drift("releases-packing")).toContain("pack.publint.strict isn't true");
  for (const id of ["releases-packing", "releases-types", "tools-browsers"]) {
    const fix = RULES.find((r) => r.id === id)?.fix;
    if (fix?.in === "files") fix.apply(dir, here);
  }
  expect(readFileSync(join(dir, "vite.config.ts"), "utf8")).toBe(
    config(
      'pack: {\n    entry: ["src/index.ts"],\n    dts: { generator: "oxc" },\n    publint: { strict: true },\n    platform: "node",\n  },',
    ),
  );
});

test("a Playwright config doesn't retry a test, and the fix writes that in", () => {
  const playwright = (text: string) => {
    const rule = RULES.find((r) => r.id === "tools-playwright-config");
    return rule?.check({ files: { "playwright.config.ts": text } } as unknown as Repo)?.drift;
  };
  const ruled = `export default defineConfig({\n  retries: 0,\n  forbidOnly: true,\n  use: { trace: "retain-on-failure" },\n});\n`;
  expect(playwright(ruled)).toEqual([]);
  // A repository with no Playwright config has nothing to check.
  expect(playwright("")).toBeUndefined();
  // A retry written as an expression isn't read as 0, and a comment naming it isn't read at all.
  const retried = `// retries: 0
export default defineConfig({
  retries: process.env.CI ? 2 : 0,
  use: { trace: "on-first-retry" },
});
`;
  expect(playwright(retried)).toEqual([
    "retries isn't 0",
    'use.trace is "on-first-retry", not "retain-on-failure"',
    "forbidOnly isn't true",
  ]);

  const dir = tmp("craftz-playwright-");
  writeFileSync(join(dir, "playwright.config.ts"), retried);
  const fix = RULES.find((r) => r.id === "tools-playwright-config")?.fix;
  if (fix?.in === "files") fix.apply(dir, here);
  const fixed = readFileSync(join(dir, "playwright.config.ts"), "utf8");
  expect(playwright(fixed)).toEqual([]);
  expect(fixed).toContain("retries: 0");
});

// What a format or lint rule finds in a config, and the config both their fixes write, run twice.
const ruledDrift = (id: string, vite: string) =>
  RULES.find((r) => r.id === id)?.check({
    files: { "vite.config.ts": vite },
    vitePlus: "1",
  } as unknown as Repo)?.drift;
const ruledFixed = (vite: string) => {
  const dir = tmp("craftz-ruled-");
  writeFileSync(join(dir, "vite.config.ts"), vite);
  for (let i = 0; i < 2; i++) {
    for (const id of ["tools-fmt", "tools-lint"]) {
      const fix = RULES.find((r) => r.id === id)?.fix;
      if (fix?.in === "files") fix.apply(dir, here);
    }
  }
  return readFileSync(join(dir, "vite.config.ts"), "utf8");
};
const LINT = RULED["lint"] as { rules: Record<string, unknown> };
const ruledConfig = config(`fmt: { proseWrap: "never" },\n\n  lint: ${written(LINT)},`);

test("a config writes out the format and lint the rules set", () => {
  expect(ruledDrift("tools-fmt", ruledConfig)).toEqual([]);
  expect(ruledDrift("tools-lint", ruledConfig)).toEqual([]);
  // A config with only its plugins has neither.
  expect(ruledDrift("tools-fmt", config("plugins: [sveltekit()],"))).toEqual([
    'fmt.proseWrap isn\'t "never"',
  ]);
  expect(ruledDrift("tools-lint", config('lint: { plugins: ["typescript"] },'))).toEqual([
    'lint.plugins is ["typescript"], not ["typescript", "unicorn", "import"]',
    'lint.categories.correctness isn\'t "error"',
    "lint.options.typeAware isn't true",
    "lint.options.typeCheck isn't true",
    ...Object.entries(LINT.rules).map(([rule, it]) => `lint.rules.${rule} isn't ${written(it)}`),
  ]);
  // A repository adds the plugins its own lint rules need, and the rule asks only for its three.
  const more = ruledConfig.replace('"import"]', '"import", "react"]');
  expect(ruledDrift("tools-lint", more)).toEqual([]);
  const short = ruledConfig.replace(
    '["typescript", "unicorn", "import"]',
    '["react", "typescript"]',
  );
  expect(ruledDrift("tools-lint", short)).toEqual([
    'lint.plugins is ["react", "typescript"], not ["react", "typescript", "unicorn", "import"]',
  ]);
});

test("the fix writes the format and lint in, and keeps what a config adds", () => {
  const rules = written(LINT.rules);
  const short = ruledConfig.replace(
    '["typescript", "unicorn", "import"]',
    '["react", "typescript"]',
  );
  expect(ruledFixed(short)).toContain('plugins: ["react", "typescript", "unicorn", "import"]');
  // A config with neither block gains both, after its last key.
  expect(ruledFixed(config("plugins: [sveltekit()],"))).toBe(
    config(
      `plugins: [sveltekit()],\n\n  fmt: { proseWrap: "never" },\n\n  lint: ${written(LINT)},`,
    ),
  );
  // A block of the config's own keeps its keys, and gains the rules' after them, or has them
  // replaced. Its plugins keep what it added.
  expect(
    ruledFixed(
      config('fmt: { ignorePatterns: generated },\n  lint: {\n    plugins: ["oxc"],\n  },'),
    ),
  ).toBe(
    config(
      `fmt: { ignorePatterns: generated, proseWrap: "never" },\n  lint: {\n    plugins: ["oxc", "typescript", "unicorn", "import"],\n    categories: { correctness: "error" },\n    options: { typeAware: true, typeCheck: true },\n    rules: ${rules},\n  },`,
    ),
  );
  // A rules block of the config's own gains each missing rule, its key quoted, since it isn't a
  // name.
  const own = ruledFixed(ruledConfig.replace(rules, '{ "no-empty": "warn" }'));
  expect(own).toContain('"no-empty": "error", "no-case-declarations": "error"');
  expect(ruledDrift("tools-lint", own)).toEqual([]);
  // A block the config works out is left by hand.
  expect(ruledFixed(config("lint: shared,"))).toBe(
    config('lint: shared,\n\n  fmt: { proseWrap: "never" },'),
  );
});

test("the values the fix writes are spelled as oxfmt formats them", async () => {
  // oxfmt keeps an object or a list on one line where it fits in 100 columns, and puts each key
  // or entry on its own line where it doesn't.
  const laid = (key: string, value: unknown, indent: string): string[] => {
    const line = `${indent}${keyed(key)}: ${written(value)},`;
    if (line.length <= 100 || typeof value !== "object" || value === null) return [line];
    if (Array.isArray(value))
      return [
        `${indent}${keyed(key)}: [`,
        ...value.map((it) => `${indent}  ${written(it)},`),
        `${indent}],`,
      ];
    return [
      `${indent}${keyed(key)}: {`,
      ...Object.entries(value).flatMap(([inner, it]) => laid(inner, it, `${indent}  `)),
      `${indent}},`,
    ];
  };
  const lines = Object.entries(RULED).flatMap(([block, keys]) => laid(block, keys, "  "));
  const vite = `export default {\n${lines.join("\n")}\n};\n`;
  const fmt = RULED["fmt"] as FormatConfig;
  expect((await format("vite.config.ts", vite, fmt)).code).toBe(vite);
});

test("a site ships through craftz deploy", () => {
  const rule = RULES.find((r) => r.id === "scripts-ship");
  const drift = (name: string, ship: string, site = true) =>
    rule?.check({ pkg: { name, scripts: { ship } }, worker: site || undefined } as unknown as Repo)
      ?.drift;
  expect(drift("x", "craftz deploy")).toEqual([]);
  expect(drift(CRAFTZ, "node src/cli.ts deploy")).toEqual([]);
  expect(drift("x", "cf deploy --prebuilt")).toEqual([
    "ship is cf deploy --prebuilt, not craftz deploy",
  ]);
  expect(drift("x", "cf deploy --prebuilt", false)).toBeUndefined();
});

test("craftz's version is its own, exactly", () => {
  const own = JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8")) as {
    version: string;
  };
  expect(VERSIONS[CRAFTZ]).toBe(own.version);
});

test("the files craftz owns are its own word for word, and the fix writes them whole", () => {
  const read = (file: string) => readFileSync(join(here, file), "utf8");
  const ci = read(".github/workflows/ci.yml");
  const workspace = read("pnpm-workspace.yaml");
  const dir = tmp("craftz-owned-");
  const pkg = { name: "x", devDependencies: { "vite-plus": "1.0.0" } };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  writeFileSync(join(dir, ".github/workflows/ci.yml"), ci.replace("name: Verify", "name: Check"));
  writeFileSync(
    join(dir, "pnpm-workspace.yaml"),
    workspace.replace("esbuild: true", "esbuild: false"),
  );
  const files = () =>
    Object.fromEntries(
      [".github/workflows/ci.yml", "pnpm-workspace.yaml"].map((file) => [
        file,
        readFileSync(join(dir, file), "utf8"),
      ]),
    );
  const repo = () => ({ pkg, files: files(), deps: pkg.devDependencies, vitePlus: "1.0.0" });
  const ids = ["github-ci", "tools-workspace"];
  const rules = RULES.filter((r) => ids.includes(r.id));
  expect(rules.map((rule) => rule.check(repo() as unknown as Repo)?.drift)).toEqual([
    ["pnpm-workspace.yaml differs from craftz's"],
    [".github/workflows/ci.yml differs from craftz's"],
  ]);
  for (const rule of rules) if (rule.fix?.in === "files") rule.fix.apply(dir, here);
  expect(files()).toEqual({ ".github/workflows/ci.yml": ci, "pnpm-workspace.yaml": workspace });
  expect(rules.map((rule) => rule.check(repo() as unknown as Repo)?.drift)).toEqual([[], []]);
});

test("the editor's settings are compared as JSON, and a repository on Svelte adds Svelte's", () => {
  const settings = ".vscode/settings.json";
  const extensions = ".vscode/extensions.json";
  const read = (file: string) => JSON.parse(readFileSync(join(here, file), "utf8")) as object;
  const rule = RULES.find((r) => r.id === "tools-editor");
  const repo = (files: object, svelte?: boolean) =>
    ({ pkg: {}, files, deps: svelte ? { svelte: "5.0.0" } : {} }) as unknown as Repo;
  // Laid out otherwise, as `vp fmt` can, it's still the reference's.
  const spread = {
    [settings]: JSON.stringify(read(settings), null, 4),
    [extensions]: JSON.stringify(read(extensions), null, 4),
  };
  expect(rule?.check(repo(spread))?.drift).toEqual([]);
  expect(rule?.check(repo(spread, true))?.drift).toEqual([
    `${settings} differs from craftz's`,
    `${extensions} differs from craftz's`,
  ]);
  const app = {
    [settings]: JSON.stringify({ ...read(settings), ...read(`svelte/${settings}`) }),
    [extensions]: JSON.stringify({
      recommendations: ["oxc.oxc-vscode", "vitest.explorer", "svelte.svelte-vscode"],
    }),
  };
  expect(rule?.check(repo(app, true))?.drift).toEqual([]);
});

// A plain `vp check` stopped at formatting and hid the lint and type errors behind it.
test("check runs vp check to the end, then prose check and craftz check after a framework's checker, and the fix adds them once", () => {
  const dir = tmp("craftz-check-");
  const file = join(dir, "package.json");
  const check = "svelte-kit sync && vp check && svelte-check";
  writeFileSync(
    file,
    JSON.stringify({ scripts: { check }, devDependencies: { "vite-plus": "0.0.0" } }),
  );
  const rule = RULES.find((r) => r.id === "scripts-check");
  const read = () => JSON.parse(readFileSync(file, "utf8")) as Pkg;
  const drift = () => rule?.check({ pkg: read(), vitePlus: "0.0.0" } as Repo)?.drift;
  expect(drift()).toEqual([
    "check runs vp check without --continue-on-error",
    "check doesn't run pnpm prose check",
    "check doesn't run pnpm craftz check",
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(read().scripts?.["check"]).toBe(
    "svelte-kit sync && vp check --continue-on-error && svelte-check && pnpm prose check && pnpm craftz check",
  );
  expect(drift()).toEqual([]);
});

test("a SvelteKit check runs svelte-check with tsrs after vp check, and the fix writes it where it stands", () => {
  const dir = tmp("craftz-svelte-step-");
  const file = join(dir, "package.json");
  const rule = RULES.find((r) => r.id === "scripts-check");
  const write = (check: string) =>
    writeFileSync(
      file,
      JSON.stringify({
        scripts: { check },
        devDependencies: { "vite-plus": "0.0.0", "@sveltejs/kit": "3.5.2" },
      }),
    );
  const read = () => JSON.parse(readFileSync(file, "utf8")) as Pkg;
  const drift = () => rule?.check({ pkg: read(), vitePlus: "0.0.0" } as Repo)?.drift;
  const fixed = (check: string) => {
    write(check);
    for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
    expect(drift()).toEqual([]);
    return read().scripts?.["check"];
  };
  const svelte = "svelte-check --tsgo";
  const vp = "TSRS_LINT_RUN_EXTERNAL_CODE=1 vp check --continue-on-error";
  const tail = "pnpm prose check && pnpm craftz check";
  write(`svelte-kit sync && vp check --continue-on-error && ${tail}`);
  expect(drift()).toEqual([`check doesn't run ${svelte}`, `check doesn't run ${vp}`]);
  expect(fixed(`svelte-kit sync && vp check --continue-on-error && ${tail}`)).toBe(
    `svelte-kit sync && ${vp} && ${svelte} && ${tail}`,
  );
  expect(fixed(`vp check && ${tail}`)).toBe(`${vp} && ${svelte} && ${tail}`);
  expect(
    fixed(
      `vp check --continue-on-error && svelte-check --tsgo --tsconfig ./tsconfig.svelte.json && ${tail}`,
    ),
  ).toBe(`${vp} && ${svelte} && ${tail}`);
});

// A Vite+ that stops reading the variable fails here, before a SvelteKit repository finds out.
test("the installed Vite+ runs a content mapper with the variable the rules set, and not without", () => {
  const { dir, ran } = mapperProject();
  const [variable = "", value] = RUN_MAPPERS.trim().split("=");
  const checked = (env: NodeJS.ProcessEnv) => {
    const vp = join(here, "..", "node_modules", ".bin", "vp");
    const run = spawnSync(vp, ["check", "--no-fmt", "a.ts"], { cwd: dir, encoding: "utf8", env });
    return run.stdout + run.stderr;
  };
  expect(checked({ ...process.env, [variable]: undefined })).toContain("--runExternalCode");
  expect(ran()).toBe(false);
  checked({ ...process.env, [variable]: value });
  expect(ran()).toBe(true);
}, 20_000);

test("fix runs the repository's own generators after vp check --fix, and the fix keeps only those", () => {
  const dir = tmp("craftz-fix-");
  const file = join(dir, "package.json");
  const write = (fix: string) =>
    writeFileSync(
      file,
      JSON.stringify({
        scripts: { fix, test: "vp test", paths: "node paths.ts" },
        devDependencies: { "vite-plus": "0.0.0" },
      }),
    );
  const rule = RULES.find((r) => r.id === "scripts-fix");
  const read = () => JSON.parse(readFileSync(file, "utf8")) as Pkg;
  const drift = () => rule?.check({ pkg: read(), vitePlus: "0.0.0" } as Repo)?.drift;
  write("vp check --fix && pnpm run paths");
  expect(drift()).toEqual([]);
  write("oxfmt && vp check --fix && pnpm run paths && pnpm run gone && pnpm run test && node x.ts");
  expect(drift()).toEqual([
    "fix doesn't start with vp check --fix",
    "fix runs oxfmt, which isn't pnpm run of a generator",
    "fix runs pnpm run gone, and the repository has no gone script",
    "fix runs pnpm run test, which is craftz's script, not a generator",
    "fix runs node x.ts, which isn't pnpm run of a generator",
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(read().scripts?.["fix"]).toBe("vp check --fix && pnpm run paths");
  expect(drift()).toEqual([]);
  // On SvelteKit it starts with the variable that lets the lint run the content mapper.
  const kit = read();
  kit.devDependencies = { ...kit.devDependencies, "@sveltejs/kit": "3.5.2" };
  writeFileSync(file, JSON.stringify(kit));
  const start = "TSRS_LINT_RUN_EXTERNAL_CODE=1 vp check --fix";
  expect(drift()).toEqual([`fix doesn't start with ${start}`]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(read().scripts?.["fix"]).toBe(`${start} && pnpm run paths`);
  expect(drift()).toEqual([]);
});

// A verify as every repository chained it before `all`, with a step of the repository's own.
const chained = (own: string[] = []) =>
  [
    "pnpm check",
    "pnpm prose check",
    "pnpm prose outline",
    "pnpm craftz check",
    "pnpm test",
    "pnpm build",
    ...own,
    "pnpm prose build",
  ].join(" && ");
const VITE = `import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
`;

test("a chained verify moves to the all task, and the fix moves it once", () => {
  const dir = tmp("craftz-verify-");
  const scripts = { check: "vp check", test: "vp test --run", build: "vp pack" };
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      scripts: { ...scripts, verify: chained() },
      devDependencies: { "vite-plus": "0.0.0" },
    }),
  );
  writeFileSync(join(dir, "vite.config.ts"), VITE);
  const rule = RULES.find((r) => r.id === "scripts-verify");
  const read = () => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  const vite = () => readFileSync(join(dir, "vite.config.ts"), "utf8");
  const drift = () =>
    rule?.check({
      pkg: read(),
      files: { "vite.config.ts": vite() },
      vitePlus: "0.0.0",
    } as unknown as Repo)?.drift;
  expect(drift()).toEqual([`verify is ${chained()}, not vp run --no-bail --log grouped all`]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(read().scripts).toEqual({
    ...scripts,
    site: "prose build",
    verify: "vp run --no-bail --log grouped all",
  });
  expect(vite()).toBe(
    VITE.replace(
      "\n});",
      `

  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
      checked: { command: "pnpm run check", cache: { input: [{ auto: true }, "!.prose/**", "!dist/**"], env: ["CRAFTZ_PACKED"] } },
      tested: { command: "pnpm run test", cache: { input: [{ auto: true }, "!.prose/**", "!dist/**"] } },
      built: { command: "pnpm run build", cache: { input: [{ auto: true }, "!.prose/**"] } },
      all: { command: "true", cache: false, dependsOn: ["checked", "tested", "built", "site"] },
    },
  },
});`,
    ),
  );
  expect(drift()).toEqual([]);
});

test("a verify that stops at the first failure drifts, and the fix adds --no-bail alone", () => {
  const dir = tmp("craftz-bail-");
  const scripts = { check: "vp check", verify: "vp run --log grouped all" };
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ scripts, devDependencies: { "vite-plus": "0.0.0" } }),
  );
  const config = `export default {
  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
      checked: { command: "pnpm run check", cache: { input: [{ auto: true }, "!.prose/**", "!dist/**"], env: ["CRAFTZ_PACKED"] } },
      all: { command: "true", cache: false, dependsOn: ["checked"] },
    },
  },
};
`;
  writeFileSync(join(dir, "vite.config.ts"), config);
  const rule = RULES.find((r) => r.id === "scripts-verify");
  const read = () => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  const drift = () =>
    rule?.check({
      pkg: read(),
      files: { "vite.config.ts": readFileSync(join(dir, "vite.config.ts"), "utf8") },
      vitePlus: "0.0.0",
    } as unknown as Repo)?.drift;
  expect(drift()).toEqual([
    "verify is vp run --log grouped all, not vp run --no-bail --log grouped all",
  ]);
  if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(read().scripts).toEqual({ ...scripts, verify: "vp run --no-bail --log grouped all" });
  expect(readFileSync(join(dir, "vite.config.ts"), "utf8")).toBe(config);
  expect(drift()).toEqual([]);
});

test("an all that runs test and build as scripts drifts, and the fix moves it to the cached form", () => {
  const dir = tmp("craftz-cached-");
  const scripts = {
    check: "vp check",
    test: "vp test --run",
    build: "vp pack",
    site: "prose build",
    verify: "vp run --no-bail --log grouped all",
  };
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ scripts, devDependencies: { "vite-plus": "0.0.0" } }),
  );
  const old = `export default {
  run: {
    tasks: {
      size: { command: "pnpm run size", dependsOn: ["build"] },
      all: { command: "true", cache: false, dependsOn: ["check", "test", "build", "size", "site"] },
    },
  },
};
`;
  writeFileSync(join(dir, "vite.config.ts"), old);
  const rule = RULES.find((r) => r.id === "scripts-verify");
  const vite = () => readFileSync(join(dir, "vite.config.ts"), "utf8");
  const drift = () =>
    rule?.check({
      pkg: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg,
      files: { "vite.config.ts": vite() },
      vitePlus: "0.0.0",
    } as unknown as Repo)?.drift;
  expect(drift()?.length).toBeGreaterThan(0);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(drift()).toEqual([]);
  const after = vite();
  expect(after).toContain('dependsOn: ["checked", "tested", "built", "size", "site"]');
  expect(after).toContain('size: { command: "pnpm run size", dependsOn: ["built"] }');
  expect(after).toContain('"!.prose/**", "!dist/**"');
});

// A verify the fix moves as far as it can, with what the check says of the steps it leaves.
function leftByHand(verify: string) {
  const dir = tmp("craftz-verify-");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ scripts: { verify }, devDependencies: { "vite-plus": "0.0.0" } }),
  );
  writeFileSync(join(dir, "vite.config.ts"), VITE);
  const rule = RULES.find((r) => r.id === "scripts-verify");
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  const vite = readFileSync(join(dir, "vite.config.ts"), "utf8");
  const drift = rule?.check({
    pkg,
    files: { "vite.config.ts": vite },
    vitePlus: "0.0.0",
  } as unknown as Repo)?.drift;
  return { scripts: pkg.scripts, vite, drift };
}

test("a verify with a step of its own moves as far as it can, and names the step", () => {
  const { scripts, vite, drift } = leftByHand(chained(["pnpm size"]));
  const verify = "pnpm check && pnpm test && pnpm build && pnpm size && pnpm site";
  expect(scripts).toEqual({ site: "prose build", verify });
  expect(vite).toBe(VITE);
  expect(drift).toEqual([
    `verify is ${verify}, not vp run --no-bail --log grouped all`,
    "pnpm size needs a task in vite.config.ts that waits for what it needs",
  ]);
});

test("a step that ran after one it may need is named, and left in the chain", () => {
  const { scripts, vite, drift } = leftByHand(
    "pnpm check && pnpm prose check && pnpm craftz check && pnpm build && pnpm test",
  );
  const verify = "pnpm check && pnpm build && pnpm test";
  expect(scripts).toEqual({ verify });
  expect(vite).toBe(VITE);
  expect(drift).toEqual([
    `verify is ${verify}, not vp run --no-bail --log grouped all`,
    "pnpm test runs after pnpm build, so it's a task in vite.config.ts if it needs it",
  ]);
});

const UNPINNED =
  "vite.config.ts doesn't pin rootDirs in sveltekit's typescript.config, so each task rewrites the shared tsconfig";
const UNPREPARED =
  "prepare doesn't run svelte-kit sync, so tasks may write the shared tsconfig together";
const PINNED = `typescript: { config: (config: Record<string, object>) => ({ ...config, compilerOptions: { ...config["compilerOptions"], rootDirs: ["../..", "../../.svelte-kit/types"] } }) },`;
// A config as base writes it, with sveltekit() called inside a lazy plugin.
const sveltekitConfig = (more: string) => `export default defineConfig({
  plugins: [
    lazyPlugins(async () => {
      const { sveltekit } = await import("@sveltejs/kit/vite");
      return [sveltekit({ outDir: process.env.SVELTEKIT_OUT_DIR ?? ".svelte-kit", ${more} })];
    }),
  ],
});
`;

test("the fix pins the shared tsconfig's rootDirs, and syncs first in prepare", () => {
  const dir = tmp("craftz-sveltekit-pin-");
  const scripts = { prepare: "vp config" };
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ private: true, scripts, devDependencies: { "@sveltejs/kit": "3.0.0" } }),
  );
  const file = join(dir, "vite.config.ts");
  writeFileSync(file, sveltekitConfig("adapter: adapter()"));
  const rule = RULES.find((r) => r.id === "scripts-sveltekit");
  const read = () => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  const check = () =>
    rule?.check({
      pkg: read(),
      files: { "vite.config.ts": readFileSync(file, "utf8") },
    } as unknown as Repo)?.drift;
  const fix = () => rule?.fix?.in === "files" && rule.fix.apply(dir, here);
  expect(check()).toEqual([UNPINNED, UNPREPARED]);
  fix();
  expect(check()).toEqual([]);
  expect(read().scripts?.["prepare"]).toBe("svelte-kit sync && vp config");
  const fixed = readFileSync(file, "utf8");
  expect(fixed).toContain("// oxlint-disable-next-line typescript/no-deprecated");
  // SvelteKit types the argument as `any`, which a repository's lint may refuse to read.
  expect(fixed).toContain("config: (config: Record<string, object>) => ({");
  fix();
  expect(readFileSync(file, "utf8")).toBe(fixed);

  // A repository's own function may set it by assignment.
  writeFileSync(
    file,
    sveltekitConfig(
      'typescript: { config: (config) => { config.compilerOptions.rootDirs = ["../..", "../../.svelte-kit/types"]; } },',
    ),
  );
  expect(check()).toEqual([]);

  // A `typescript` option of the repository's own is left for a person, and so is other rootDirs.
  const own = sveltekitConfig(
    'typescript: { config: (config) => { config.compilerOptions.rootDirs = ["../.."]; } },',
  );
  writeFileSync(file, own);
  fix();
  expect(readFileSync(file, "utf8")).toBe(own);
  expect(check()).toEqual([UNPINNED]);

  // A pin in a comment, or outside sveltekit(), isn't one.
  writeFileSync(file, sveltekitConfig(`/* ${PINNED} */`));
  expect(check()).toEqual([UNPINNED]);
  writeFileSync(file, `${sveltekitConfig("")}const other = { ${PINNED} };\n`);
  expect(check()).toEqual([UNPINNED]);
});

test("a SvelteKit build, preview and test write apart from check, and the fix prefixes them", () => {
  const dir = tmp("craftz-sveltekit-");
  const scripts = { build: "vp build", preview: "vp preview", test: "vp test --run" };
  const pkg = { private: true, scripts, devDependencies: { "@sveltejs/kit": "3.0.0" } };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  const rule = RULES.find((r) => r.id === "scripts-sveltekit");
  const read = () => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  const check = (files: Record<string, string>) =>
    rule?.check({ pkg: read(), files } as unknown as Repo)?.drift;
  const out = "SVELTEKIT_OUT_DIR=.svelte-kit/build";
  const apart = "SVELTEKIT_OUT_DIR=.svelte-kit/test";
  expect(check({})).toEqual([
    `build doesn't start with ${out}, so it writes where check reads`,
    `preview doesn't start with ${out}, so it writes where check reads`,
    `test doesn't start with ${apart}, so it writes where check reads`,
    "vite.config.ts doesn't set outDir from process.env.SVELTEKIT_OUT_DIR",
    UNPINNED,
    UNPREPARED,
  ]);
  if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(read().scripts).toEqual({
    build: `${out} vp build`,
    preview: `${out} vp preview`,
    test: `${apart} vp test --run`,
    prepare: "svelte-kit sync",
  });
  expect(check({ "vite.config.ts": sveltekitConfig(PINNED) })).toEqual([]);
  const other = { ...pkg, devDependencies: {} };
  writeFileSync(join(dir, "package.json"), JSON.stringify(other));
  expect(check({})).toBeUndefined();
});

test("an outline script that only runs prose outline goes, and one of its own stays", () => {
  const dir = tmp("craftz-outline-");
  const file = join(dir, "package.json");
  const rule = RULES.find((r) => r.id === "scripts-prose");
  const pkgOf = () => readPkg(dir);
  const drift = () => rule?.check({ pkg: pkgOf() } as unknown as Repo)?.drift;
  writeFileSync(file, JSON.stringify({ scripts: { prose: "prose", outline: "prose outline" } }));
  expect(drift()).toEqual(["has an outline script, which `pnpm prose outline` replaces"]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(pkgOf().scripts).toEqual({ prose: "prose" });
  expect(drift()).toEqual([]);
  writeFileSync(file, JSON.stringify({ scripts: { prose: "prose", outline: "node o.ts" } }));
  expect(drift()).toEqual([]);
});

test("an AGENTS.md that still has the Outline section is told to drop it, and the fix does", () => {
  const dir = tmp("craftz-retired-");
  const file = join(dir, "AGENTS.md");
  const rule = RULES.find((r) => r.id === "docs-agents");
  writeFileSync(join(dir, "package.json"), "{}");
  const ours = readFileSync(join(here, "AGENTS.md"), "utf8");
  writeFileSync(file, `${ours}\n## Outline\n\nEvery file.\n\n@outline.md\n`);
  if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  writeFileSync(file, `${readFileSync(file, "utf8")}\n## Outline\n\n@outline.md\n`);
  const check = () =>
    rule?.check({
      pkg: {},
      files: { "AGENTS.md": readFileSync(file, "utf8"), "CLAUDE.md": "@AGENTS.md" },
    } as unknown as Repo)?.drift;
  expect(check()).toEqual(["Outline section, which craftz no longer shares"]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(readFileSync(file, "utf8")).not.toContain("@outline.md");
  expect(check()).toEqual([]);
});

test("an AGENTS.md has the pull request steps for what it is, a package or not", () => {
  const rule = RULES.find((r) => r.id === "docs-agents");
  const PACKAGE = "- In a package, ";
  const OTHER = "- In a repository that isn't a package, ";
  const reference = readFileSync(join(here, "AGENTS.md"), "utf8");
  for (const [pkg, has, lacks] of [
    [{}, PACKAGE, OTHER],
    [{ private: true }, OTHER, PACKAGE],
  ] as const) {
    const dir = tmp("craftz-agents-");
    const file = join(dir, "AGENTS.md");
    const check = () =>
      rule?.check({
        pkg,
        files: { "AGENTS.md": readFileSync(file, "utf8"), "CLAUDE.md": "@AGENTS.md" },
      } as unknown as Repo)?.drift;
    writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
    writeFileSync(file, reference);
    // The reference has both, so a repository that copies it whole has one too many.
    expect(reference).toContain(`\n${has}`);
    expect(reference).toContain(`\n${lacks}`);
    expect(check()).toEqual(["craftz section differs from craftz's"]);
    if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
    const fixed = readFileSync(file, "utf8");
    expect(fixed).toContain(`\n${has}`);
    expect(fixed).not.toContain(`\n${lacks}`);
    expect(check()).toEqual([]);
    if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
    expect(readFileSync(file, "utf8")).toBe(fixed);
  }
});

test("each step in the plan's Next is a task, and the fix turns a numbered step into one", () => {
  const dir = tmp("craftz-plan-");
  mkdirSync(join(dir, "docs"));
  const file = join(dir, "docs", "plan.md");
  writeFileSync(
    file,
    "# Plan\n\nSummary.\n\n## Next, in order\n\n1. **One.** First.\n   - a detail\n2. **Two.**\n- [x] **Done.**\n\n**On hold:** a note.\n\n## Where it is\n\n- **Started.**\n",
  );
  const rule = RULES.find((r) => r.id === "docs-plan");
  const check = () =>
    rule?.check({ files: { "docs/plan.md": readFileSync(file, "utf8") } } as unknown as Repo)
      ?.drift;
  expect(check()).toEqual(["docs/plan.md has 2 steps in Next that aren't - [ ] tasks"]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(readFileSync(file, "utf8")).toBe(
    "# Plan\n\nSummary.\n\n## Next, in order\n\n- [ ] **One.** First.\n   - a detail\n- [ ] **Two.**\n- [x] **Done.**\n\n**On hold:** a note.\n\n## Where it is\n\n- **Started.**\n",
  );
  expect(check()).toEqual([]);
});

test("a doc's link into the rules names an id they have", () => {
  const rule = RULES.find((r) => r.id === "docs-links");
  const check = (text: string, file = "docs/lessons.md") =>
    rule?.check({ files: { [file]: text, "vite.config.ts": `// ${text}` } } as unknown as Repo)
      ?.drift;
  const site = "https://craftz.amitkaps.com/docs/rules.md";
  expect(check(`See [it](${site}#measure-before-changing) and [that](${site}#docs-plan).`)).toEqual(
    [],
  );
  expect(
    check(`[Gone](${site}#measure-first), [here](rules.md#nowhere), [page](${site}).`),
  ).toEqual(["docs/lessons.md links rules.md#measure-first, which these rules don't have"]);
  expect(check(`[Old](${site}#versions-playwright).`, "docs/development.md")).toEqual([
    "docs/development.md links rules.md#versions-playwright, which these rules don't have",
  ]);
});

test("a site's Worker is written as cf's config is, and the survey reads its folder from ship", () => {
  const pkg = JSON.stringify({ scripts: { ship: "craftz deploy .prose" } });
  const drift = (text: string) => {
    const files = { "cloudflare.config.ts": text, "package.json": pkg };
    const repo = { files, worker: worker(files) } as unknown as Repo;
    return RULES.find((r) => r.id === "cloudflare-site")?.check(repo)?.drift;
  };
  const config = `export default {
  worker: {
    name: "x",
    compatibilityDate: "${COMPATIBILITY_DATE}",
    domains: ["x.amitkaps.com"],
    workersDev: false,
    previewUrls: false,
  },
};
`;
  expect(drift(config)).toEqual([]);
  expect(drift(config.replace(COMPATIBILITY_DATE, "2026-01-01"))).toEqual([
    `worker.compatibilityDate is "2026-01-01", not "${COMPATIBILITY_DATE}"`,
  ]);
  expect(drift(config.replace("    workersDev: false,\n", ""))).toEqual([
    "worker.workersDev isn't false",
  ]);
  expect(worker({ "cloudflare.config.ts": config, "package.json": pkg })).toMatchObject({
    domain: "x.amitkaps.com",
    workersDev: false,
    previewUrls: false,
    directory: ".prose",
    namesFolder: false,
    deploys: "static",
  });
  // cf 1.0's config has no assets.directory, so one that still names it drifts, and is read until
  // the fix moves it.
  const named = config.replace(
    "    previewUrls: false,\n",
    '    previewUrls: false,\n    assets: { directory: "dist" },\n',
  );
  expect(drift(named)).toEqual(["names its folder as assets.directory, which ship names now"]);
  expect(worker({ "cloudflare.config.ts": named })).toMatchObject({
    directory: "dist",
    namesFolder: true,
  });
});

test("a cloudflare.config.ts with SvelteKit's adapter is an app, which ships no folder", () => {
  const config = `export default { worker: { name: "x", domains: ["x.amitkaps.com"] } };\n`;
  const pkg = (deps: Record<string, string>, ship: string) =>
    JSON.stringify({ devDependencies: deps, scripts: { ship } });
  const app = worker({
    "cloudflare.config.ts": config,
    "package.json": pkg({ "@sveltejs/adapter-cloudflare": "10.0.0" }, "craftz deploy"),
  });
  expect(app).toMatchObject({ deploys: "app", directory: undefined });
  const ship = (files: Record<string, string>) => {
    const repo = { files, pkg: JSON.parse(files["package.json"]!) as Pkg, worker: worker(files) };
    return RULES.find((r) => r.id === "scripts-ship")?.check(repo as unknown as Repo)?.drift;
  };
  expect(
    ship({
      "cloudflare.config.ts": config,
      "package.json": pkg({ "@sveltejs/adapter-cloudflare": "10.0.0" }, "craftz deploy"),
    }),
  ).toEqual([]);
  // Cloudflare's plugin alone leaves it static, for cloudflare-static to take out.
  expect(
    worker({
      "cloudflare.config.ts": config,
      "package.json": pkg({ "@cloudflare/vite-plugin": "2.0.0" }, "craftz deploy dist"),
    }),
  ).toMatchObject({ deploys: "static", directory: "dist" });
  expect(
    ship({ "cloudflare.config.ts": config, "package.json": pkg({}, "craftz deploy") }),
  ).toEqual(["ship is craftz deploy, which names no folder, as in craftz deploy dist"]);
});

test("a ship script names its folder after craftz deploy", () => {
  expect(shipped("craftz deploy .prose")).toBe(".prose");
  expect(shipped("node src/cli.ts deploy site/dist")).toBe("site/dist");
  expect(shipped("pnpm run build && craftz deploy dist")).toBe("dist");
  expect(shipped("craftz deploy")).toBeUndefined();
  expect(shipped("craftz deploy a b")).toBeUndefined();
  expect(shipped(undefined)).toBeUndefined();
});

test("the fix writes the Worker's date and addresses in, and moves its folder to ship", () => {
  const dir = tmp("craftz-site-");
  const file = join(dir, "cloudflare.config.ts");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { ship: "craftz deploy" } }));
  writeFileSync(
    file,
    `/** A comment. */

export default {
  worker: {
    name: "x",
    domains: ["x.amitkaps.com"],
    assets: { directory: "dist" },
  },
};
`,
  );
  const rule = RULES.find((r) => r.id === "cloudflare-site");
  const files = () => ({
    "cloudflare.config.ts": readFileSync(file, "utf8"),
    "package.json": readFileSync(join(dir, "package.json"), "utf8"),
  });
  const repo = () => ({ files: files(), worker: worker(files()) }) as unknown as Repo;
  expect(rule?.check(repo())?.drift).toEqual([
    `worker.compatibilityDate isn't "${COMPATIBILITY_DATE}"`,
    "worker.workersDev isn't false",
    "worker.previewUrls isn't false",
    "names its folder as assets.directory, which ship names now",
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(readFileSync(file, "utf8")).toBe(`/** A comment. */

export default {
  worker: {
    name: "x",
    domains: ["x.amitkaps.com"],
    compatibilityDate: "${COMPATIBILITY_DATE}",
    workersDev: false,
    previewUrls: false,
  },
};
`);
  expect(readPkg(dir).scripts?.ship).toBe("craftz deploy dist");
  expect(rule?.check(repo())?.drift).toEqual([]);
});

test("removing a key keeps the keys beside it, and drops the comments above it", () => {
  const config = `export default {
  worker: {
    assets: {
      directory: ".prose",
      // Serve the 404 page.
      notFoundHandling: "404-page",
    },
  },
};
`;
  expect(withoutKey(config, ["worker", "assets", "directory"])).toBe(`export default {
  worker: {
    assets: {
      // Serve the 404 page.
      notFoundHandling: "404-page",
    },
  },
};
`);
  expect(withoutKey(config, ["worker", "assets", "notFoundHandling"])).toBe(`export default {
  worker: {
    assets: {
      directory: ".prose",
    },
  },
};
`);
  expect(withoutKey(config, ["worker", "nothing"])).toBe(config);
});

test("a static site installs nothing of Cloudflare's, and the fix takes it out, once, but for its Vite config", () => {
  const dir = tmp("craftz-static-");
  const config = `export default {
  worker: { name: "x", domains: [], assets: { directory: ".prose" } },
};
`;
  writeFileSync(join(dir, "cloudflare.config.ts"), config);
  const pkg = {
    scripts: { build: "vp pack", verify: "pnpm build && pnpm prose build && vp build" },
    devDependencies: { "@cloudflare/vite-plugin": "2.0.0", cf: "1.0.0", "vite-plus": "1.3.0" },
  };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  writeFileSync(
    join(dir, "vite.config.ts"),
    `import { defineConfig, lazyPlugins } from "vite-plus";
import { craftz } from "@amitkaps/craftz";

export default defineConfig({
  plugins: [
    craftz(),
    lazyPlugins(async () => {
      const { cloudflare } = await import("@cloudflare/vite-plugin");
      return [cloudflare({ assetsOnly: true })];
    }),
  ],

  // The site is the folder \`prose build\` writes.
  publicDir: ".prose",
});
`,
  );
  const rule = RULES.find((r) => r.id === "cloudflare-static");
  const drift = () => {
    const read = (file: string) => readFileSync(join(dir, file), "utf8");
    const own = JSON.parse(read("package.json")) as Pkg;
    const files = { "vite.config.ts": read("vite.config.ts"), "cloudflare.config.ts": config };
    const repo = { pkg: own, files, deps: own.devDependencies, worker: worker(files) };
    return rule?.check(repo as unknown as Repo)?.drift;
  };
  expect(drift()).toEqual([
    "depends on cf, which a static site doesn't use",
    "depends on @cloudflare/vite-plugin, which a static site doesn't use",
    "vite.config.ts loads Cloudflare's plugin",
    "verify runs vp build, with no index.html or SvelteKit to build",
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(drift()).toEqual(["vite.config.ts loads Cloudflare's plugin"]);
});

test("a static site SvelteKit builds keeps vp build, and the fix leaves it", () => {
  const dir = tmp("craftz-sveltekit-");
  const config = `export default {
  worker: { name: "x", domains: [], assets: { directory: "build" } },
};
`;
  writeFileSync(join(dir, "cloudflare.config.ts"), config);
  const verify = "vp run --no-bail --log grouped all";
  const pkg = {
    scripts: { build: "vp build", verify },
    devDependencies: { "@sveltejs/kit": "3.0.0", wrangler: "4.0.0" },
  };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  const rule = RULES.find((r) => r.id === "cloudflare-static");
  const own = () => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Pkg;
  const files = { "cloudflare.config.ts": config };
  const drift = () =>
    rule?.check({
      pkg: own(),
      files,
      deps: own().devDependencies,
      worker: worker(files),
    } as unknown as Repo)?.drift;
  expect(drift()).toEqual(["depends on wrangler, which a static site doesn't use"]);
  if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(drift()).toEqual([]);
  expect(own().scripts).toEqual({ build: "vp build", verify });
});

test("a wrangler config is no Worker, and cloudflare-config names it, held or not", () => {
  const wrangler = { "wrangler.toml": 'name = "base"\n', "wrangler.jsonc": '{ "name": "base" }' };
  expect(worker(wrangler)).toBeUndefined();
  const rule = RULES.find((r) => r.id === "cloudflare-config");
  // craftz deploys only with cf, so there's no wrangler for a hold to keep.
  expect(rule?.holdable).toBeFalsy();
  const drift = (files: Record<string, string>) =>
    rule?.check({ files, worker: worker(files) } as unknown as Repo)?.drift;
  const moved = "write cloudflare.config.ts, as cf's config is, and delete it";
  expect(drift(wrangler)).toEqual([
    `has wrangler.jsonc, which craftz doesn't deploy: ${moved}`,
    `has wrangler.toml, which craftz doesn't deploy: ${moved}`,
  ]);
  const cf = { "cloudflare.config.ts": 'export default { worker: { name: "base" } };\n' };
  expect(drift(cf)).toEqual([]);
  expect(drift({ ...cf, "wrangler.toml": wrangler["wrangler.toml"] })).toEqual([
    `has wrangler.toml, which craftz doesn't deploy: ${moved}`,
  ]);
  expect(drift({})).toBeUndefined();
});

// tsrs may be one, since it's the build Vite+ type-checks with, as its own test says.
test("the reference is on no pre-release but a tsrs Vite+ pins", () => {
  const deps = { ...standard.dependencies, ...standard.devDependencies };
  const pre = Object.keys(deps).filter((name) => /^\d+\.\d+\.\d+-/.test(deps[name] ?? ""));
  expect(pre.filter((name) => name !== "tsrs")).toEqual([]);
});

test("a package's ruleset requires ci and label from Actions, and any other's no check", () => {
  const checks = (pkg: Pkg) =>
    rulesetFor(pkg).rules.flatMap((rule) => rule.parameters?.["required_status_checks"] ?? []);
  expect(checks({ name: "x" })).toEqual([
    { context: "ci", integration_id: 15368 },
    { context: "label", integration_id: 15368 },
  ]);
  const laptop = rulesetFor({ private: true }).rules.map((rule) => rule.type);
  expect(laptop).not.toContain("required_status_checks");
  expect(laptop).toContain("pull_request");
  // A ruleset that still requires a check drifts, since nothing outside a package posts one.
  const rule = RULES.find((r) => r.id === "github-rules");
  const old = rulesetFor({ name: "x" }).rules;
  expect(rule?.check({ pkg: { private: true }, rules: old } as unknown as Repo)?.drift).toEqual([
    "a required status checks rule, which no check outside a package passes",
  ]);
});

test("a repository that isn't a package has no CI workflow, and the fix deletes it", () => {
  const dir = tmp("craftz-laptop-");
  const ci = ".github/workflows/ci.yml";
  const pkg = { private: true };
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  writeFileSync(join(dir, ci), readFileSync(join(here, ci), "utf8"));
  const rule = RULES.find((r) => r.id === "github-ci");
  const repo = () =>
    ({
      pkg,
      files: existsSync(join(dir, ci)) ? { [ci]: readFileSync(join(dir, ci), "utf8") } : {},
    }) as unknown as Repo;
  expect(rule?.check(repo())?.drift).toEqual([`has a ${ci}`]);
  if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(existsSync(join(dir, ci))).toBe(false);
  expect(rule?.check(repo())?.drift).toEqual([]);
});

test("a tsconfig writes out the reference's options and its own include, and the fix writes it so", () => {
  const dir = tmp("craftz-tsconfig-");
  writeFileSync(join(dir, "package.json"), "{}");
  const file = join(dir, "tsconfig.json");
  const rule = RULES.find((r) => r.id === "tools-tsconfig");
  const drift = () =>
    rule?.check({
      pkg: {},
      files: { "tsconfig.json": readFileSync(file, "utf8") },
    } as unknown as Repo)?.drift;
  const { compilerOptions } = JSON.parse(readFileSync(join(here, "tsconfig.json"), "utf8")) as {
    compilerOptions: Record<string, unknown>;
  };
  const options: Record<string, unknown> = { ...compilerOptions, strict: false, outDir: "dist" };
  delete options["noEmit"];
  // A tsconfig's comments and trailing commas parse.
  writeFileSync(
    file,
    `{\n  // Its own options.\n  "extends": "${CRAFTZ}/tsconfig.json",\n  "compilerOptions": ${JSON.stringify(options)},\n  "include": ["src", "// not a comment"],\n}\n`,
  );
  expect(drift()).toEqual([
    "tsconfig.json sets extends",
    "compilerOptions.strict is false, not true",
    "compilerOptions.noEmit is undefined, not true",
    "compilerOptions sets outDir, which the rules don't",
  ]);
  for (let i = 0; i < 2; i++) if (rule?.fix?.in === "files") rule.fix.apply(dir, here);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
    compilerOptions,
    include: ["src", "// not a comment"],
  });
  expect(drift()).toEqual([]);
});

// A repository's pnpm settings with one dependency pnpm leaves alone, and what checks it.
const ignoring = () => {
  const workspace = readFileSync(join(here, "pnpm-workspace.yaml"), "utf8");
  const held = `${workspace}
update:
  ignoreDeps:
    # Plot 0.6.18 ships no types beside its default export. Look again when exports is fixed.
    - "@observablehq/plot"
`;
  const pkg = {
    name: "x",
    devDependencies: { "vite-plus": "1.0.0", "@observablehq/plot": "0.6.17" },
  };
  const repoOf = (text: string, deps: Record<string, string> = pkg.devDependencies) =>
    ({ pkg, files: { "pnpm-workspace.yaml": text }, deps, vitePlus: "1.0.0" }) as unknown as Repo;
  const rule = (id: string) => RULES.find((r) => r.id === id)!;
  return { workspace, held, pkg, repoOf, rule };
};

test("a dependency pnpm leaves alone is the repository's own, and the fix keeps it", () => {
  const { workspace, held, pkg, repoOf, rule } = ignoring();
  const dir = tmp("craftz-ignored-");

  // The block isn't drift from the reference, and the rule for it finds nothing.
  expect(rule("tools-workspace").check(repoOf(held))?.drift).toEqual([]);
  expect(rule("tools-ignored").check(repoOf(held))?.drift).toEqual([]);

  // Each way the block goes wrong.
  const drift = (text: string, deps?: Record<string, string>) =>
    rule("tools-ignored").check(repoOf(text, deps))?.drift;
  expect(drift(held, { "vite-plus": "1.0.0" })).toEqual([
    "@observablehq/plot is ignored, but isn't a dependency",
  ]);
  expect(drift(held.replace(/ {4}#.*\n/, ""))).toEqual([
    "@observablehq/plot is ignored with no reason above it",
  ]);
  expect(drift(held, { "@observablehq/plot": "^0.6.17" })).toEqual([
    "@observablehq/plot is ^0.6.17, which lets a fresh install take a newer release",
  ]);
  expect(drift(held.replace('@observablehq/plot"', 'tsrs"'), { tsrs: "7.0.0" })).toEqual([
    "tsrs is a tool craftz moves, so hold its rule instead",
  ]);
  expect(rule("tools-ignored").check(repoOf(workspace))).toBeUndefined();
  // A line outside the shape is reported and never guessed at.
  expect(drift(held.replace('- "@observablehq', '* "@observablehq'))).toEqual([
    'pnpm-workspace.yaml has "* "@observablehq/plot"", which isn\'t in an ignoreDeps list',
    'pnpm-workspace.yaml has "a reason with no dependency under it", which isn\'t in an ignoreDeps list',
  ]);

  // The fix writes the reference's file and puts the block back.
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  writeFileSync(join(dir, "pnpm-workspace.yaml"), held.replace("esbuild: true", "esbuild: false"));
  const fix = rule("tools-workspace").fix;
  if (fix?.in === "files") fix.apply(dir, here);
  const after = readFileSync(join(dir, "pnpm-workspace.yaml"), "utf8");
  expect(after).toContain("esbuild: true");
  expect(after).toContain("# Plot 0.6.18 ships no types");
  expect(after).toContain("@observablehq/plot");
  expect(rule("tools-workspace").check(repoOf(after))?.drift).toEqual([]);
});

test("pnpm's names before 12.28 are drift, and the fix renames them with each reason kept", () => {
  const { held, pkg, repoOf, rule } = ignoring();
  const dir = tmp("craftz-ignored-");
  writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  const fix = rule("tools-workspace").fix;
  const old = held.replace("update:\n  ignoreDeps:", "updateConfig:\n  ignoreDependencies:");
  expect(rule("tools-workspace").check(repoOf(old))?.drift).toEqual([
    "pnpm-workspace.yaml differs from craftz's",
  ]);
  expect(rule("tools-ignored").check(repoOf(old))?.drift).toEqual([]);
  writeFileSync(join(dir, "pnpm-workspace.yaml"), old);
  if (fix?.in === "files") fix.apply(dir, here);
  expect(readFileSync(join(dir, "pnpm-workspace.yaml"), "utf8")).toBe(held);
});

test("a packed candidate's tarball is not drift in tools-craftz, and anything else still is", () => {
  const rule = RULES.find((r) => r.id === "tools-craftz")!;
  const repo = { deps: { [CRAFTZ]: "file:/tmp/craftz.tgz" } } as unknown as Repo;
  expect(rule.check(repo)?.drift).toHaveLength(1);
  process.env.CRAFTZ_PACKED = "1";
  try {
    expect(rule.check(repo)).toBeUndefined();
  } finally {
    delete process.env.CRAFTZ_PACKED;
  }
});

test("a package has exactly the release-notes labels, and any other repository's are its own", () => {
  const rule = RULES.find((r) => r.id === "releases-labels")!;
  const names = ["breaking", "added", "fixed", "changed", "docs", "internal"];
  const drift = (pkg: Pkg, labels: string[]) =>
    rule.check({ pkg, departures: {}, files: {}, deps: {}, labels })?.drift ?? [];
  expect(drift({}, names)).toEqual([]);
  expect(drift({}, [...names.filter((n) => n !== "changed"), "improved", "bug"])).toEqual([
    "no changed label",
    "label improved, which no notes read",
    "label bug, which no notes read",
  ]);
  // A repository with no release notes keeps what it made, like a label its own workflow files under.
  expect(drift({ private: true }, ["bug", "fuzz"])).toEqual([]);
  expect(
    rule.check({ pkg: { private: true }, departures: {}, files: {}, deps: {}, labels: ["fuzz"] }),
  ).toBeUndefined();
});

test("tools-test keeps agents' worktrees out of the tests, and the fix keeps the list's own", () => {
  const exclude = ["**/node_modules/**", "**/.git/**", ".claude/worktrees/**"];
  const drift = (vite: string) =>
    RULES.find((r) => r.id === "tools-test")?.check({
      files: { "vite.config.ts": vite },
      vitePlus: "1",
    } as unknown as Repo)?.drift;
  const fixed = (vite: string) => {
    const dir = tmp("craftz-test-rule-");
    writeFileSync(join(dir, "vite.config.ts"), vite);
    const fix = RULES.find((r) => r.id === "tools-test")?.fix;
    if (fix?.in === "files") fix.apply(dir, here);
    return readFileSync(join(dir, "vite.config.ts"), "utf8");
  };
  const ruled = config(`test: { exclude: ${written(exclude)} },`);
  expect(drift(ruled)).toEqual([]);
  // Vitest's own default `include` is `**/*.test.ts`, which reaches a worktree's tests.
  expect(drift(config("plugins: [],"))).toEqual([`test.exclude isn't ${written(exclude)}`]);
  expect(fixed(config("plugins: [],"))).toContain(`test: { exclude: ${written(exclude)} }`);
  // Writing `exclude` replaces Vitest's defaults, so a list without them gains them too.
  const own = config('test: { exclude: ["tests/**/e2e/**", "node_modules/**"] },');
  expect(drift(own)).toHaveLength(1);
  expect(fixed(own)).toContain(
    'exclude: ["tests/**/e2e/**", "node_modules/**", "**/node_modules/**", "**/.git/**", ".claude/worktrees/**"]',
  );
  // A list that holds something the config works out keeps it.
  const spread = config(
    'test: { exclude: ["a/**", ...(process.env.BENCH ? [] : ["**/*.bench.test.ts"])] },',
  );
  expect(fixed(spread)).toContain('...(process.env.BENCH ? [] : ["**/*.bench.test.ts"])');
  expect(fixed(spread)).toContain(".claude/worktrees/**");
});
