import { listOf, number, object, text } from "./readers.ts";
/** @prose
 * # align's report
 *
 * While `pnpm align` runs, each step prints a dot as each repository ends it, and `✗` for one that
 * fails there, which then drops out of the steps after it. The report at the end says what the
 * run did, from the rows the steps fill in.
 *
 * A table gives each step's time for each repository, so a slow one stands out. A time is the
 * step's own work, not the wait for another repository's turn to verify. Each version that moved
 * is one line, with the repositories it moved in, since a release moves most of them alike. Then
 * the files a fix brought, what's left by hand, and what failed, which print `none` when empty,
 * since those are what a run is read for.
 *
 * A repository left by hand or failed gets no pull request, so nothing in it moved, and its
 * versions and files aren't listed. Its own `craftz upgrade` does the fix again, before the steps
 * that are left. What's left for review, what's held, the settings and the pull
 * requests print only when there are any. A held dependency is one a repository tells pnpm to
 * leave, so it prints on every run with its reason, and no one forgets it's there. A last line counts the outcomes.
 */

/** The steps every repository takes, in order, as the table's columns. */
export const STEPS = ["clone", "upgrade", "install", "verify"] as const;
export type Step = (typeof STEPS)[number];

/** A version that moved, or a dependency a fix added or removed. */
export type Move = { name: string; from?: string | undefined; to?: string | undefined };

/** One repository's run, as the steps fill it in. A step's cell is its time, `✗` where it
 *  failed, or `in line` for the verify a repository already in line skips. */
export type Row = {
  repo: string;
  cells: Partial<Record<Step, string>>;
  status?: "verified" | "in line" | "left by hand" | "failed";
  moved: Move[];
  /** Files a fix brought from craftz, or deleted. */
  files: string[];
  /** New majors, left for review. */
  review: string[];
  /** Dependencies the repository tells pnpm to leave, each with its reason. */
  held: string[];
  byHand: string[];
  failed?: string;
  settings: string[];
  pr?: string;
};

export const row = (repo: string): Row => ({
  repo,
  cells: {},
  moved: [],
  files: [],
  review: [],
  held: [],
  byHand: [],
  settings: [],
});

/** @prose
 * # What's left by hand
 *
 * A step that fails leaves craftz check's warnings that aren't held, and oxlint's errors, each as
 * its rule and where it is, like `no-empty: test/vendor.ts:340`. So the report names the line a
 * release's notes ask to change.
 *
 * The errors are read from oxlint's JSON, which `align` asks for after a step fails, not from the
 * frames it prints. Without it, the printed `Found` line stands in, without the time it took. The
 * time differs on each run, so each step that ran the lint would list it again.
 */
export function leftByHand(output: string, lint = ""): string[] {
  const found: string[] = [];
  for (const line of output.split("\n")) {
    const warning = /^ {4}craftz: warning: (.*)/.exec(line);
    if (warning && !line.includes("; held: ")) found.push(warning[1]!);
  }
  const errors = lintErrors(lint);
  if (errors.length) found.push(...errors);
  else {
    const count = output.split("\n").find((line) => /^Found \d+ errors?/.test(line));
    if (count) found.push(count.replace(/ \(.*\)$/, ""));
  }
  return [...new Set(found)];
}

const LABEL = object({}, { span: object({}, { line: number }) });
const DIAGNOSTIC = object(
  {},
  { code: text, severity: text, filename: text, labels: listOf(LABEL) },
);
const LINTED = object({}, { diagnostics: listOf(DIAGNOSTIC) });

// Each error in `vp lint --format json` as its rule and where it is. Anything else reads as none.
function lintErrors(json: string): string[] {
  try {
    const { diagnostics = [] } = LINTED(JSON.parse(json), "the lint's output");
    return diagnostics.flatMap(({ code, severity, filename, labels }) => {
      const rule = /\(([\w/-]+)\)$/.exec(code ?? "")?.[1];
      const line = labels?.[0]?.span?.line;
      return severity === "error" && rule && filename && line
        ? [`${rule}: ${filename}:${line}`]
        : [];
    });
  } catch {
    return [];
  }
}

/** A move as one line, as the pull request lists it. */
export function moveLine({ name, from, to }: Move): string {
  return to ? `${name} ${to}, from ${from ?? "nothing"}` : `${name} removed`;
}

const arrow = ({ name, from, to }: Move): string =>
  to ? `${name} ${from ?? "nothing"} → ${to}` : `${name} removed`;

const pad = (lines: [string, string][]): string[] => {
  const width = Math.max(...lines.map(([left]) => left.length));
  return lines.map(([left, right]) => `  ${left.padEnd(width)}   ${right}`.trimEnd());
};

/** Each step's time for each repository, each column as wide as its widest cell. */
export function table(rows: Row[]): string[] {
  const width = Math.max(...rows.map(({ repo }) => repo.length));
  const cells = rows.map((r) => STEPS.map((step) => r.cells[step] ?? ""));
  const widths = STEPS.map((step, i) => Math.max(step.length, ...cells.map((c) => c[i]!.length)));
  const line = (first: string, row: readonly string[]) =>
    `  ${first.padEnd(width)}${row.map((cell, i) => `  ${cell.padStart(widths[i]!)}`).join("")}`;
  return [line("", STEPS), ...rows.map((r, i) => line(r.repo, cells[i]!).trimEnd())];
}

// A section, with one line for each repository's entries, or `none`.
function section(title: string, rows: Row[], of: (row: Row) => string[], always: boolean) {
  const lines = rows.flatMap((row) => of(row).map((entry): [string, string] => [row.repo, entry]));
  if (!lines.length) return always ? [`${title}: none`] : [];
  return [title, ...pad(lines)];
}

/** The report at the end of a run. */
export function report(rows: Row[]): string[] {
  const kept = rows.filter((r) => r.status !== "left by hand" && r.status !== "failed");
  const moved = new Map<string, string[]>();
  for (const { repo, moved: moves } of kept) {
    for (const move of moves) moved.set(arrow(move), [...(moved.get(arrow(move)) ?? []), repo]);
  }
  const count = (status: Row["status"]) => rows.filter((r) => r.status === status).length;
  const left = count("left by hand");
  const failed = count("failed");
  const total = [
    `${count("verified")} verified`,
    `${count("in line")} in line`,
    ...(left ? [`${left} left by hand`] : []),
    `${failed} failed`,
  ];
  const sections = [
    table(rows),
    moved.size
      ? ["Moved", ...pad([...moved].map(([move, repos]) => [move, repos.join(", ")]))]
      : ["Moved: none"],
    section("From craftz", kept, (r) => r.files, true),
    section("Left for review", rows, (r) => r.review, false),
    section("Held", rows, (r) => r.held, false),
    section("By hand", rows, (r) => r.byHand, true),
    section("Failed", rows, (r) => (r.failed ? [r.failed] : []), true),
    section("Settings", rows, (r) => r.settings, false),
    section("Pull requests", rows, (r) => (r.pr ? [r.pr] : []), false),
    [`${left || failed ? "✗" : "✓"} ${total.join(", ")}`],
  ];
  return sections
    .filter((lines) => lines.length)
    .flatMap((lines, i) => (i ? ["", ...lines] : lines));
}

/** @prose
 * # What to do next
 *
 * `pnpm bump` ends with the steps that are left, each a whole instruction with its command, so an
 * agent that ran it before a release knows whether to release or to act first. A person reads it
 * the same way.
 *
 * What's left for review never blocks a release, since a new major is a choice. What failed or is
 * left by hand does, because nothing merged for it. A preview pushed nothing, so it says how to
 * push, and a run that changed nothing says there's nothing to merge.
 */
export function next(rows: Row[], local: boolean): string[] {
  const failed = rows.some((r) => r.status === "failed");
  const byHand = rows.some((r) => r.status === "left by hand");
  const steps: string[] = [];
  if (failed) {
    steps.push(
      "Read the log of each repository under Failed, in the folder printed above, fix the cause, and run `pnpm bump` again.",
    );
  }
  if (byHand) {
    steps.push(
      "Make each change under By hand in this checkout, open a pull request with `pnpm pr`, and run `pnpm bump` again.",
    );
  }
  if (rows.some((r) => r.review.length)) {
    steps.push(
      "Decide each line under Left for review. A new major, or a pnpm or Node version that is pinned by hand, isn't taken for you, and none of it blocks a release. To take pnpm or Node, preview it with `pnpm bump --take <names>`, the names joined by commas, and push it with `pnpm bump --push --take <names>`. To take a major, change its version in the reference, open a pull request with `pnpm pr`, and run `pnpm bump` again. To leave one, do nothing, and the next bump lists it again.",
    );
  }
  const changed = rows.some((r) => (local ? r.status === "verified" : r.pr));
  if (local && changed) {
    steps.push(
      "This was a preview, and it pushed nothing. Run `pnpm bump --push`, with the same `--take`, to open the pull request.",
    );
  } else if (!failed && !byHand) {
    steps.push(
      changed
        ? "The pull request merged, so `main` holds this bump. The release can go ahead with `pnpm craftz release`."
        : "Nothing changed, so there's no pull request. The release can go ahead with `pnpm craftz release`.",
    );
  }
  return steps.length ? ["Next", ...steps.map((step) => `  ${step}`)] : [];
}
