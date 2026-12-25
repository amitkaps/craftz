/** @prose
 * # A clone
 *
 * One repository's clone in an align run, and what the run knows of it: its log, the versions it
 * had before, and what it leaves by hand. [align.ts](align.ts) runs the steps, and each step's
 * commands run here, so their output lands in the repository's log.
 */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { readJson, readPkg } from "./reference.ts";
import { RUN_EXTERNAL } from "./edit.ts";
import { leftByHand, type Row } from "./report.ts";

/** craftz's own name among the repositories, since its run moves the reference too. */
export const SELF = "craftz";

/** Runs a command, as `execFile` does, with its output as text. */
export const run = promisify(execFile);

/** The part of a `package.json` align reads. */
export type Pkg = {
  private?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/** Versions, by package name. */
export type Deps = Record<string, string>;

/** Every dependency a `package.json` names, with its version. */
export const depsOf = (pkg: Pkg): Deps => ({ ...pkg.dependencies, ...pkg.devDependencies });

/** Runs a command in a clone, with its output kept in the repository's log. */
export async function sh(
  dir: string,
  log: string[],
  cmd: string,
  ...args: string[]
): Promise<string> {
  log.push(`$ ${cmd} ${args.join(" ")}`);
  try {
    const { stdout, stderr } = await run(cmd, args, { cwd: dir, maxBuffer: 64 << 20 });
    log.push(stdout, stderr);
    return stdout;
  } catch (error) {
    const { stdout = "", stderr = "" } = error as { stdout?: string; stderr?: string };
    log.push(stdout, stderr);
    throw error;
  }
}

/** A repository in a run: its row of the report, its clone and log, and what the run found. */
export type State = Row & {
  dir: string;
  log: string[];
  before: Deps;
  updates?: number;
  superseded?: boolean;
};

/** The versions a repository moves, and in craftz, the reference's too, which is what bump moves. */
export function versionsIn(dir: string, repo: string): Deps {
  const own = depsOf(readPkg(dir));
  if (repo !== SELF) return own;
  const reference = depsOf(readJson(join(dir, "reference", "package.json")) as Pkg);
  return {
    ...own,
    ...Object.fromEntries(Object.entries(reference).map(([name, v]) => [`${name} (reference)`, v])),
  };
}

/** What a failed step leaves by hand, read from its output by `leftByHand`, with oxlint's JSON
 *  when it ran the lint, or the step's first line when it printed none. */
export async function findings(error: unknown, dir: string): Promise<string[]> {
  const {
    stdout = "",
    stderr = "",
    message = "",
  } = error as {
    stdout?: string;
    stderr?: string;
    message?: string;
  };
  const output = `${stdout}\n${stderr}`;
  const ranLint = /^Found \d+ errors?/m.test(output);
  const lint = ranLint ? await lintJson(dir) : "";
  const found = leftByHand(output, lint);
  return found.length ? found : [message.split("\n")[0] ?? ""];
}

// The lint again, in the format that names each error's rule and line. It exits 1 on an error, and
// its output is what's wanted then. It may run content mappers, as a SvelteKit `check` does, or
// it reports the tsconfig's mapper as the one error, in place of those the step found.
const lintJson = (dir: string): Promise<string> =>
  run("pnpm", ["exec", "vp", "lint", "--format", "json"], {
    cwd: dir,
    maxBuffer: 64 << 20,
    env: { ...process.env, [RUN_EXTERNAL]: "1" },
  }).then(
    ({ stdout }) => stdout,
    (error: unknown) =>
      typeof error === "object" && error && "stdout" in error && typeof error.stdout === "string"
        ? error.stdout
        : "",
  );
