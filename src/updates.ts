/** @prose
 * # Updates
 *
 * A repository's own libraries, like zod or happy-dom, move to their newest release within the
 * major version they're on, which pnpm's one-day wait allows.
 *
 * A new major can change what the code has to do, so it's listed in the pull request rather than
 * taken. Below 1.0, a minor counts as a major, as npm's ranges treat it. Our own packages are taken at any version, since their numbers
 * only count releases, and what a release changes is in its notes.
 *
 * A pre-release is pinned by hand, as [`tools-beta`](../docs/rules.md#tools-beta) says, since its
 * tags don't say which build goes with which. Once npm's latest for it is a
 * release at its major or later, that's listed too.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { staleActions } from "./actions.ts";
import {
  HELD_BY_HAND,
  type Newer,
  chosen,
  heldLine,
  newerTools,
  setupTaking,
  taking,
} from "./held.ts";
import { parseDocument } from "yaml";
import { pinWorkerd } from "./runtime.ts";
import { writePkg } from "./rules/shared.ts";
import { OWNER, graduated, isPrerelease, readPkg } from "./reference.ts";
import { sh } from "./clone.ts";
import { textIn } from "./shape.ts";

function breaking(from: string, to: string): boolean {
  const [a = 0, b = 0] = from.split(".").map(Number);
  const [c = 0, d = 0] = to.split(".").map(Number);
  return a !== c || (a === 0 && b !== d);
}

/** Moves a clone's libraries within their majors, leaving out `skip`, and lists the majors left. */
export async function update(dir: string, log: string[], skip: string[]): Promise<string[]> {
  let out: string;
  try {
    out = await sh(dir, log, "pnpm", "outdated", "--format", "json");
  } catch (error) {
    // pnpm outdated exits 1 when anything is outdated, with the list on stdout.
    out = textIn(error, "stdout");
  }
  const found = JSON.parse(out || "{}") as Record<string, { current: string; latest: string }>;
  const minor: string[] = [];
  const majors: string[] = [];
  for (const [name, { current, latest }] of Object.entries(found)) {
    // pnpm 12 lists the `devEngines` runtime and package manager as dev dependencies. Updating
    // one rewrites a floor as an exact version, so they're left to `heldTools`, which lists them.
    if (skip.includes(name) || HELD_BY_HAND.includes(name)) continue;
    if (isPrerelease(current)) {
      if (graduated(current, latest)) {
        majors.push(`${name} ${latest}, a release of the beta ${current}`);
      }
      continue;
    }
    if (breaking(current, latest) && !name.startsWith(`@${OWNER}/`))
      majors.push(`${name} ${latest}, from ${current}`);
    else minor.push(name);
  }
  if (minor.length) await sh(dir, log, "pnpm", "update", "--latest", ...minor);
  return majors;
}

/** @prose
 * # craftz itself
 *
 * The rules' versions are the reference's, in [reference/](../reference/README.md), so
 * `pnpm bump` moves them in craftz's own pull request, and craftz is fixed from source against
 * its new reference. The others take those versions only once craftz is released.
 *
 * The reference is installed where it stands, as a project of its own, and moves its libraries and
 * tools as above. What the install writes there is removed, so only `package.json` and the `vite`
 * override in `pnpm-workspace.yaml` change, unless a tool is taken, as [A bump](#a-bump) says.
 *
 * Every tool is in its
 * `package.json`, cf too, so one update moves them all, within pnpm's one-day wait, and each
 * stays exact.
 *
 * The reference's workflows are read too, and each action with a later major is listed beside the
 * libraries' majors, as [Actions](actions.ts) says.
 */
export async function updateReference(
  dir: string,
  log: string[],
  take: string[],
): Promise<string[]> {
  try {
    return await moveReference(dir, log, take);
  } finally {
    rmSync(join(dir, "node_modules"), { recursive: true, force: true });
    rmSync(join(dir, "pnpm-lock.yaml"), { force: true });
  }
}

/** @prose
 * # A bump
 *
 * `pnpm bump` on its own is a preview, which moves the reference in a clone and pushes nothing.
 * `--push` runs it again and opens the pull request.
 *
 * A bump that pushed straight away merged a new Vite+ before anyone was asked about it. A preview
 * runs `verify` in its clone, so what it would take can be read before any of it is merged.
 *
 * pnpm and Node are listed under Left for review and never taken on their own.
 * `--take` names the ones to take, in the preview and again with `--push`, and each goes
 * everywhere the reference states it. Before, each was moved by hand, five edits in four files.
 */
/** Moves what the installed `vite-plus` chooses with it: pnpm's override points every `vite` at
 *  its build of Vite, and `tsrs` is the build it type-checks with, which `svelte-check` loads.
 *  `tsrs` moves only here, since it has to stay the build Vite+ pins, pre-release or not. */
function pinViteBuilds(dir: string): void {
  const vitePlus = JSON.parse(
    readFileSync(join(dir, "node_modules", "vite-plus", "package.json"), "utf8"),
  ) as { dependencies?: Record<string, string> };
  const vite = vitePlus.dependencies?.["vite"];
  if (!vite) throw new Error("vite-plus depends on no vite, so pnpm's override can't name it");
  const settings = join(dir, "pnpm-workspace.yaml");
  const doc = parseDocument(readFileSync(settings, "utf8"));
  doc.setIn(["overrides", "vite"], vite);
  writeFileSync(settings, doc.toString());
  // Vite+ pins its tsrs as `=<version>`, and anything else is a range no build can be read from.
  const tsrs = /^=(\S+)$/.exec(vitePlus.dependencies?.["tsrs"] ?? "")?.[1];
  if (!tsrs) throw new Error("vite-plus pins no exact tsrs, so the reference's can't follow it");
  const pkg = readPkg(dir);
  if (!pkg.devDependencies?.["tsrs"]) throw new Error("the reference has no tsrs to move");
  pkg.devDependencies["tsrs"] = tsrs;
  writePkg(dir, pkg);
}

async function moveReference(dir: string, log: string[], take: string[]): Promise<string[]> {
  await sh(dir, log, "pnpm", "install", "--ignore-scripts");
  // `@playwright/test` is held to the version whose Chromium the cloud image ships, and `tsrs` is
  // the build the new Vite+ pins, which `pinViteBuilds` reads.
  const majors = await update(dir, log, ["@playwright/test", "tsrs"]);
  // cf moves with the rest, and the workerd it brings sets the Workers' date.
  const cf = readPkg(dir).devDependencies?.["cf"];
  if (cf) pinWorkerd(cf, join(dir, "..", "src", "workerd.json"));
  pinViteBuilds(dir);
  const found = await newerTools(readPkg(dir));
  const taken = chosen(found, take);
  if (taken.length) takeTools(dir, taken);
  const left = found.filter((it) => !taken.some((each) => each.name === it.name));
  return [...majors, ...staleActions(dir), ...left.map(heldLine)];
}

// Each tool taken goes everywhere the reference states it, as [held.ts](held.ts#taking-one) says.
function takeTools(dir: string, taken: Newer[]): void {
  writePkg(dir, taking(readPkg(dir), taken));
  const setup = join(dir, "cloud-setup.sh");
  writeFileSync(setup, setupTaking(readFileSync(setup, "utf8"), taken));
}
