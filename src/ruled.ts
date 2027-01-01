/** @prose
 * # What the rules set
 *
 * The values every Vite+ config writes out, and the ones a Playwright config and a package's `pack` do.
 * They're stated once, here, from `tools-fmt`, `tools-lint`, `tools-test`, `releases-packing` and `releases-types`.
 *
 * The checks compare a config's values with them, and the fixes write them in, spelled as
 * `written` spells them, which is how oxfmt lays out a short block.
 *
 * `craftz()` used to fill them in. A config that only read them through the plugin left them out
 * of the file, so a repository's format, lint and pack changed with craftz's version, where
 * nothing in its own files showed it.
 */

/** A Vite+ config, or a block of one. */
export type Config = { [key: string]: unknown };

/** How `vp fmt` lays a file out, past its defaults. */
export const FMT: { proseWrap: "never" } = { proseWrap: "never" };

/** The folders no test is read from.
 *
 *  Naming `exclude` replaces Vitest's own, so its two stay. A worktree an agent works in sits
 *  under `.claude/worktrees/` with a copy of the tests, which an include of every `.test.ts` file
 *  reaches and runs beside the repository's. */
export const UNTESTED: string[] = ["**/node_modules/**", "**/.git/**", ".claude/worktrees/**"];

/** What the rules set, by block. */
export const RULED: Config = {
  fmt: FMT,
  lint: {
    plugins: ["typescript", "unicorn", "import"],
    categories: { correctness: "error" },
    options: { typeAware: true, typeCheck: true },
    // Each rule beyond oxlint's correctness category earned its place in a trial across the
    // repositories from 2026-11-21. In nearly three weeks the only disable comments were two
    // for `no-deprecated`, so none of them is noise.
    rules: Object.fromEntries([
      ...[
        "no-empty",
        "no-case-declarations",
        "import/no-empty-named-blocks",
        ...[
          "no-unnecessary-type-assertion",
          "no-unnecessary-condition",
          "no-floating-promises",
          "no-misused-promises",
          "await-thenable",
          "no-base-to-string",
          "no-deprecated",
          "require-array-sort-compare",
          "restrict-template-expressions",
          "no-unsafe-enum-comparison",
          "only-throw-error",
          "no-redundant-type-constituents",
          "restrict-plus-operands",
          "unbound-method",
          "prefer-promise-reject-errors",
          "no-unsafe-function-type",
          "no-misused-spread",
          "no-explicit-any",
          "no-unsafe-return",
          "no-unsafe-argument",
          "use-unknown-in-catch-callback-variable",
          "no-unsafe-assignment",
          "no-unsafe-member-access",
          "no-unsafe-call",
          "no-unnecessary-type-parameters",
        ].map((rule) => `typescript/${rule}`),
      ].map((rule): [string, unknown] => [rule, "error"]),
      // A `switch` over a union names every case or has a `default`, which says the rest are
      // handled alike. Without the option a `default` doesn't count, so a switch over a parser's
      // node types would list twenty cases it doesn't handle.
      [
        "typescript/switch-exhaustiveness-check",
        ["error", { considerDefaultExhaustiveForUnions: true }],
      ],
    ]),
  },
  test: { exclude: UNTESTED },
};

/** What the rules set in a repository's `playwright.config.ts`, from `tools-playwright-config`. */
export const PLAYWRIGHT: Config = {
  // A failed test isn't retried, so a flaky one fails the run the first time it flakes. A trace
  // on the first retry would never be written, so one is kept for each failure instead.
  retries: 0,
  use: { trace: "retain-on-failure" },
  // A stray `test.only` fails the run on a laptop too, where it's cheaper to catch than in CI.
  forbidOnly: true,
};

/** What the rules set in a package's `pack`, by block. Where it runs is `tools-browsers`'. */
export const PACKED: Config = {
  publint: { strict: true },
  dts: { generator: "oxc" },
};

/** A key as it's written, bare when it's a name, like `typeAware`, and quoted otherwise, like
 *  `"no-empty"`. */
export const keyed = (key: string): string =>
  /^(?:[A-Za-z_$][\w$]*|0|[1-9]\d*)$/.test(key) ? key : JSON.stringify(key);

/** A value as oxfmt writes it in a config, like `{ typeAware: true, typeCheck: true }`. */
export function written(value: unknown): string {
  if (value instanceof RegExp) return String(value);
  if (Array.isArray(value)) return `[${value.map(written).join(", ")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).map(([key, it]) => `${keyed(key)}: ${written(it)}`);
    return `{ ${entries.join(", ")} }`;
  }
  return JSON.stringify(value);
}
