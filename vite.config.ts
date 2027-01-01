/** @prose
 * # The build
 *
 * One Vite+ config packs the package and checks it. `vp pack` writes ESM with its types, and
 * runs publint, which fails the build on a package npm would serve badly.
 *
 * The browsers and the Workers' date are worked out here and written in, as
 * [pinned.ts](src/pinned.ts) says. browser-compat-data, where the browsers come from, stays out
 * of the bundle.
 *
 * markz is bundled, though it's a devDependency, so a repository's install doesn't carry it for
 * the few lines `cli.ts` prints findings with. It's the only dependency the build may take in,
 * so another one bundled by mistake fails the build. Rolldown names a chunk that several others
 * import after one module in it, and the one `cli.ts` and `new.ts` share read as if `gone.ts`
 * were 186 kB. So a shared chunk is named `shared`, and only a chunk loaded by `import()` keeps
 * its module's name.
 *
 * The format, lint and pack are the ones [the rules](docs/rules.md#tools-fmt) ask every
 * config to write out. craftz's site is its docs, the folder `prose build` writes, which
 * [cloudflare.config.ts](cloudflare.config.ts) names, so Vite doesn't build it.
 *
 * `verify` runs `all`, as [the rules](docs/rules.md#scripts-verify) say. `checked`, `tested` and
 * `built` are the cached tasks for `check`, `test` and `build`. The tests pack from a build of
 * their own, in a folder of their own, so `build` runs beside them ([packed.ts](tests/packed.ts)).
 */
import { defineConfig } from "vite-plus";
import { BROWSERS } from "./src/browsers.ts";
import { COMPATIBILITY_DATE } from "./src/runtime.ts";

export default defineConfig({
  fmt: { proseWrap: "never" },

  lint: {
    plugins: ["typescript", "unicorn", "import"],
    categories: { correctness: "error" },
    options: { typeAware: true, typeCheck: true },
    // Beyond correctness, rules that caught real code in a trial across craftz, prose, markz and a
    // private application: dead conditions and casts, leftover empty imports, and promises
    // nobody awaits.
    // The rules after `restrict-template-expressions` went on once no file broke them: a thrown
    // string, an unbound method, a `+` on an object, or an `any` returned or passed on.
    // The promise rules read `.ts` files, since type-aware rules don't run in a `.svelte` script.
    rules: {
      "no-empty": "error",
      "no-case-declarations": "error",
      "import/no-empty-named-blocks": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "typescript/no-unnecessary-condition": "error",
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": "error",
      "typescript/await-thenable": "error",
      "typescript/no-base-to-string": "error",
      "typescript/no-deprecated": "error",
      "typescript/require-array-sort-compare": "error",
      "typescript/restrict-template-expressions": "error",
      "typescript/no-unsafe-enum-comparison": "error",
      "typescript/only-throw-error": "error",
      "typescript/no-redundant-type-constituents": "error",
      "typescript/restrict-plus-operands": "error",
      "typescript/unbound-method": "error",
      "typescript/prefer-promise-reject-errors": "error",
      "typescript/no-unsafe-function-type": "error",
      "typescript/no-misused-spread": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/use-unknown-in-catch-callback-variable": "error",
      "typescript/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unnecessary-type-parameters": "error",
    },
    // A cast to a narrower type claims what nobody checked. [readers.ts](src/readers.ts) checks
    // JSON instead, and a line that has to claim says why. The tests still cast.
    overrides: [
      { files: ["src/**/*.ts"], rules: { "typescript/no-unsafe-type-assertion": "error" } },
    ],
  },

  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
      tested: {
        command: "pnpm run test",
        cache: { input: [{ auto: true }, "!.prose/**", "!dist/**"] },
      },
      built: { command: "pnpm run build", cache: { input: [{ auto: true }, "!.prose/**"] } },
      all: { command: "true", cache: false, dependsOn: ["checked", "tested", "built", "site"] },
      checked: {
        command: "pnpm run check",
        cache: { input: [{ auto: true }, "!.prose/**", "!dist/**"], env: ["CRAFTZ_PACKED"] },
      },
    },
  },

  pack: {
    entry: ["src/cli.ts"],
    format: ["esm"],
    platform: "node",
    // Oxc writes the types, so there's no typescript dependency, and fails on an export
    // whose type isn't written out.
    dts: { generator: "oxc" },
    publint: { strict: true },
    clean: true,
    fixedExtension: false,
    define: { __PINNED__: JSON.stringify({ browsers: BROWSERS, date: COMPATIBILITY_DATE }) },
    deps: { neverBundle: ["@mdn/browser-compat-data"], onlyBundle: ["@amitkaps/markz"] },
    outputOptions: {
      chunkFileNames: (chunk) => (chunk.isDynamicEntry ? "[name]-[hash].js" : "shared-[hash].js"),
    },
  },

  test: {
    expect: { requireAssertions: true },
    include: ["tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/.git/**", ".claude/worktrees/**"],
    globalSetup: ["tests/temp.ts", "tests/packed.ts"],
  },
});
