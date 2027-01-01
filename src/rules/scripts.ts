/** @prose
 * # The scripts rules
 *
 * The rules under [Scripts](../../docs/rules.md#scripts): the `package.json` scripts every
 * repository has, what `verify` runs, and the commands that are craftz's own, like `pr` and
 * `gone`.
 */
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Pkg, isCraftz, onSvelteKit, readPkg, standard, read, steps } from "../reference.ts";
import {
  RUN_EXTERNAL,
  allRuns,
  pinsRootDirs,
  uncached,
  withCached,
  withRootDirs,
  withVerify,
} from "../edit.ts";
import { type Worker, workerIn } from "../worker.ts";
import type { Rule } from "../types.ts";
import { writePkg, drifted } from "./shared.ts";

export const standardScripts = standard.scripts ?? {};

export const BUILT = ["dev", "build"];
export const REQUIRED = ["check", "fix", "verify", "prose"];
export const PNPM_COMMANDS = ["deploy", "publish", "audit", "ci", "pipeline", "pack"];
// Sets a script to the rules', in a repository the rule applies to.
export function setScript(
  dir: string,
  std: string,
  name: string,
  applies: (pkg: Pkg) => boolean,
): void {
  const pkg = readPkg(dir);
  const want = readPkg(std).scripts?.[name];
  if (!want || !applies(pkg)) return;
  pkg.scripts = { ...pkg.scripts, [name]: want };
  writePkg(dir, pkg);
}
// Why a step of `fix` after `vp check --fix` isn't one of the repository's own generators, or
// nothing when it is one. A generator is a script of the repository's own, so a name craftz
// gives a meaning, like `test`, isn't one.
function notGenerator(pkg: Pkg, step: string): string | undefined {
  const [pnpm, run, name, ...more] = step.split(/\s+/);
  if (pnpm !== "pnpm" || run !== "run" || !name || more.length) {
    return "which isn't pnpm run of a generator";
  }
  if (!pkg.scripts?.[name]) return `and the repository has no ${name} script`;
  if (name in standardScripts) return "which is craftz's script, not a generator";
  return undefined;
}
export const PROSE = "@amitkaps/prose";
// `vp check` runs format, lint and types, and stops at the first that fails unless told not to,
// so a formatting issue hid the lint and type errors behind it.
export const VP_CHECK = "vp check --continue-on-error";

/** @prose
 * # Content mappers in `vp check`
 *
 * tsrs reads a `.svelte` import through the tsconfig's content mapper only when told it may run
 * one, since a mapper is a package's code. `vp check` has no setting that says so yet
 * ([voidzero-dev/vite-plus#3476](https://github.com/voidzero-dev/vite-plus/issues/3476)), so a
 * SvelteKit repository's `check` and `fix` set `TSRS_LINT_RUN_EXTERNAL_CODE` before it.
 *
 * It was set in `vite.config.ts`, until Vite+ 1.11.1 stopped loading that file in the lint's
 * process. A script sets it for the terminal, `verify` and CI alike. Without it, `vp check` fails
 * on the tsconfig's mapper, so a missing one doesn't pass quietly.
 */
/** What a SvelteKit `vp check` step starts with. */
export const RUN_MAPPERS = `${RUN_EXTERNAL}=1 `;
// A `vp check` step as the repository runs it, with the variable on SvelteKit.
const linting = (pkg: Pkg, step: string): string =>
  onSvelteKit(pkg) ? `${RUN_MAPPERS}${step}` : step;
// The step without the variable, so each form of it is known as the same one.
const plainly = (step: string): string =>
  step.startsWith(RUN_MAPPERS) ? step.slice(RUN_MAPPERS.length) : step;
const isVpCheck = (step: string): boolean => ["vp check", VP_CHECK].includes(plainly(step));

/** Whether a step is the one the rules start `fix` with, on SvelteKit or not. */
export const startsFix = (step: string | undefined): boolean =>
  step !== undefined && plainly(step) === standardScripts.fix;

// What `check` runs after `vp check`. prose's own repository builds its command line before it
// can check, so its prose check is a task of its own.
export const checkedBy = (pkg: Pkg): string[] =>
  pkg.name === PROSE ? ["pnpm craftz check"] : ["pnpm prose check", "pnpm craftz check"];
// How a SvelteKit repository checks its `.svelte` files' types: with tsrs, through the content
// mapper `tsconfig.json` registers, as `tools-svelte-check` says.
export const SVELTE_CHECK = "svelte-check --tsgo";
// A step that runs svelte-check some other way, which the fix rewrites where it stands.
const isSvelteCheck = (step: string): boolean => /(^|\s)svelte-check(\s|$)/.test(step);
// A SvelteKit check's svelte-check step, as written, after `vp check`.
function withSvelteCheck(pkg: Pkg, kept: string[]): string[] {
  if (!onSvelteKit(pkg)) return kept;
  const at = kept.findIndex(isSvelteCheck);
  if (at >= 0) return kept.map((step, n) => (n === at ? SVELTE_CHECK : step));
  const after = kept.indexOf(linting(pkg, VP_CHECK)) + 1;
  return [...kept.slice(0, after), SVELTE_CHECK, ...kept.slice(after)];
}
// The scripts `all` runs, of those the repository has.
export const allFor = (pkg: Pkg): string[] =>
  ["check", "test", "build", "site"].filter((name) => pkg.scripts?.[name]);
// The steps a chained verify ran, in their order, and the script each is in `all`. Those in
// `check` now, and the outline, which nothing writes, are dropped. `prose build` is `site`.
export const CHAINED = ["pnpm check", "pnpm test", "pnpm build", "pnpm site"];
export const DROPPED = ["pnpm prose check", "pnpm prose outline", "pnpm craftz check"];

// The script craftz 0.44 and before gave every repository, which its fix removes.
const OUTLINE = "prose outline";

// `verify` as craftz 0.42 and before wrote it, which stopped every step at the first failure,
// since `vp run` had no `--no-bail`. Its fix adds the flag, and the `all` task stays.
const BAILING = "vp run --log grouped all";

/** @prose
 * # A chained verify
 *
 * A `verify` chained with `&&` ran each step after the last, so a step may need one before it.
 * The fix moves what it can know is safe. It drops the steps `check` runs now, and the outline,
 * and makes `prose build` the `site` script. When every step left is a standard one, in `all`'s
 * order, the chain moves to `all`.
 *
 * Otherwise the chain stays, shorter, and the check names each step that's left. That's a step of
 * the repository's own, or a standard one that ran after a step it may need, like a test that
 * reads the build. Each becomes a task in `vite.config.ts` that waits for what it needs, by hand,
 * since only the repository knows what that is.
 */
export function chain(verify: string): { kept: string[]; own: string[]; late: [string, string][] } {
  const kept = steps(verify)
    .filter((step) => !DROPPED.includes(step))
    .map((step) => (step === "pnpm prose build" ? "pnpm site" : step));
  const own = kept.filter((step) => !CHAINED.includes(step));
  const standard = kept.filter((step) => CHAINED.includes(step));
  const late = standard.flatMap((step, n): [string, string][] => {
    const before = standard.slice(0, n).find((it) => CHAINED.indexOf(it) > CHAINED.indexOf(step));
    return before ? [[step, before]] : [];
  });
  return { kept, own, late };
}

// Where a SvelteKit repository's `build`, `preview` and `test` keep their generated files, apart
// from the `.svelte-kit` that `check` reads, and from each other. The config reads it as `outDir`.
// `test` has its own because Vitest's SvelteKit plugin runs `svelte-kit sync` as `check` does.
// The one file they still share is kept the same for all, as [edit.ts](../edit.ts) says.
const OUT_DIRS: Record<string, string> = {
  build: "build",
  preview: "build",
  test: "test",
};
export const SVELTEKIT_SCRIPTS = Object.keys(OUT_DIRS);
export const sveltekitOut = (script: string): string =>
  `SVELTEKIT_OUT_DIR=.svelte-kit/${OUT_DIRS[script]}`;
// Install runs `prepare`, so the shared tsconfig is written before any task reads it.
const preparesSync = (pkg: Pkg): boolean =>
  steps(pkg.scripts?.prepare ?? "").some((step) => step.startsWith("svelte-kit sync"));
const apart = (pkg: Pkg, name: string, script: string): string =>
  onSvelteKit(pkg) ? `${sveltekitOut(name)} ${script}` : script;

export const onVitePlus = (pkg: Pkg): boolean =>
  Boolean(pkg.dependencies?.["vite-plus"] ?? pkg.devDependencies?.["vite-plus"]);

/** @prose
 * # A shared command
 *
 * `pnpm pr` and `pnpm gone` run craftz's commands, so every repository takes the same steps from
 * the version it installs, and `pnpm craftz` runs any of them, as `pnpm prose` runs prose.
 * craftz's own repository runs them from source.
 *
 * `pr` and `gone` were once files each repository copied into `scripts/`, so the fix deletes
 * those copies, and the folder too when nothing of the repository's own is left in it.
 */
export const COMMAND_SCRIPTS = ["pr", "gone"];

export function leaveScripts(dir: string): void {
  const folder = join(dir, "scripts");
  for (const name of COMMAND_SCRIPTS) rmSync(join(folder, `${name}.ts`), { force: true });
  if (!existsSync(folder)) return;
  const left = readdirSync(folder);
  const readme = join(folder, "README.md");
  const copied = existsSync(readme) && readFileSync(readme, "utf8").includes("[pr.ts](pr.ts)");
  if (!left.length || (left.length === 1 && copied)) rmSync(folder, { recursive: true });
}

export const commandScript = (id: string, name: string): Rule => ({
  id,
  check: ({ pkg, files }) => {
    const drift: string[] = [];
    const own = name === "craftz" ? "node src/cli.ts" : `node src/cli.ts ${name}`;
    const want = isCraftz(pkg) ? own : standardScripts[name];
    const script = pkg.scripts?.[name];
    if (script !== want)
      drift.push(script ? `${name} is ${script}, not ${want}` : `no ${name} script`);
    const file = `scripts/${name}.ts`;
    if (COMMAND_SCRIPTS.includes(name) && files[file]) {
      drift.push(`has ${file}, which craftz ${name} replaces`);
    }
    return drifted(drift);
  },
  fix: {
    in: "files",
    apply: (dir, std) => {
      leaveScripts(dir);
      setScript(dir, std, name, (pkg) => !isCraftz(pkg));
    },
  },
});

/** What a site's `ship` is, with the folder a static site uploads. */
export function shipFor(pkg: Pkg, site: Worker): string {
  const deploy = isCraftz(pkg) ? "node src/cli.ts deploy" : "craftz deploy";
  return site.deploys === "static" ? `${deploy} ${site.directory}` : deploy;
}

export const SCRIPT_RULES: Rule[] = [
  {
    id: "scripts-required",
    check: ({ pkg, worker: site }) => {
      const scripts = pkg.scripts ?? {};
      // A tool, private and with no site, has nothing to serve or build.
      const tool = pkg.private && !site;
      const required = [
        ...(tool ? [] : BUILT),
        ...REQUIRED,
        ...(site ? ["ship"] : []),
        ...(site && pkg.private ? ["preview"] : []),
      ];
      return drifted(required.filter((name) => !scripts[name]).map((name) => `no ${name} script`));
    },
  },
  {
    id: "scripts-check",
    check: ({ pkg, vitePlus }) => {
      const check = pkg.scripts?.check;
      if (!vitePlus || !check) return undefined;
      const bare = steps(check).includes("vp check");
      const svelte = onSvelteKit(pkg) && !steps(check).includes(SVELTE_CHECK);
      return drifted([
        ...(bare ? ["check runs vp check without --continue-on-error"] : []),
        ...(svelte ? [`check doesn't run ${SVELTE_CHECK}`] : []),
        ...[...(bare ? [] : [linting(pkg, VP_CHECK)]), ...checkedBy(pkg)]
          .filter((step) => !steps(check).includes(step))
          .map((step) => `check doesn't run ${step}`),
      ]);
    },
    fix: {
      in: "files",
      // A vp check gains the flag, and SvelteKit's variable, where it stands. Each other missing
      // step goes last, after a framework's own checker.
      apply: (dir) => {
        const pkg = readPkg(dir);
        const check = pkg.scripts?.check;
        if (!check || !onVitePlus(pkg)) return;
        const kept = withSvelteCheck(
          pkg,
          steps(check).map((step) => (isVpCheck(step) ? linting(pkg, VP_CHECK) : step)),
        );
        const missing = checkedBy(pkg).filter((step) => !kept.includes(step));
        const next = [...kept, ...missing].join(" && ");
        if (next === steps(check).join(" && ")) return;
        pkg.scripts = { ...pkg.scripts, check: next };
        writePkg(dir, pkg);
      },
    },
  },
  {
    id: "scripts-fix",
    check: ({ pkg, vitePlus }) => {
      const fix = pkg.scripts?.fix;
      if (!vitePlus || !fix || !standardScripts.fix) return undefined;
      const start = linting(pkg, standardScripts.fix);
      const all = steps(fix);
      return drifted([
        ...(all[0] === start ? [] : [`fix doesn't start with ${start}`]),
        ...all.flatMap((step) => {
          const why = !startsFix(step) && notGenerator(pkg, step);
          return why ? [`fix runs ${step}, ${why}`] : [];
        }),
      ]);
    },
    fix: {
      in: "files",
      apply: (dir) => {
        const pkg = readPkg(dir);
        const fix = pkg.scripts?.fix;
        if (!standardScripts.fix || !onVitePlus(pkg)) return;
        const start = linting(pkg, standardScripts.fix);
        const kept = steps(fix ?? "").filter(
          (step) => !startsFix(step) && !notGenerator(pkg, step),
        );
        const want = [start, ...kept].join(" && ");
        if (fix === want) return;
        pkg.scripts = { ...pkg.scripts, fix: want };
        writePkg(dir, pkg);
      },
    },
  },
  {
    id: "scripts-one-checker",
    check: ({ pkg, vitePlus }) => {
      if (!vitePlus) return undefined;
      return drifted(
        ["lint", "fmt"]
          .filter((name) => pkg.scripts?.[name])
          .map((name) => `has a ${name} script, which check and fix cover`),
      );
    },
  },
  {
    id: "scripts-verify",
    check: ({ pkg, files, vitePlus }) => {
      const verify = pkg.scripts?.verify;
      if (!verify || !vitePlus) return undefined;
      const want = standardScripts.verify;
      if (verify !== want) {
        // prose's chain is its own, since its prose check is a task of its own.
        const { own, late } =
          pkg.name === PROSE || verify === BAILING ? { own: [], late: [] } : chain(verify);
        return drifted([
          `verify is ${verify}, not ${want}`,
          ...own.map(
            (step) => `${step} needs a task in vite.config.ts that waits for what it needs`,
          ),
          ...late.map(
            ([step, before]) =>
              `${step} runs after ${before}, so it's a task in vite.config.ts if it needs it`,
          ),
        ]);
      }
      const vite = files["vite.config.ts"] ?? "";
      const all = allRuns(vite);
      if (!all) return drifted(["vite.config.ts has no all task"]);
      return drifted([
        ...allFor(pkg)
          .filter((name) => !all.includes(name))
          .map((name) => `all doesn't run ${name}`),
        ...uncached(vite, allFor(pkg), onSvelteKit(pkg)).map(
          ([path, value]) => `${path.join(".")} isn't ${JSON.stringify(value)}, the cached form`,
        ),
      ]);
    },
    fix: {
      in: "files",
      apply: (dir, std) => {
        const pkg = readPkg(dir);
        const verify = pkg.scripts?.verify;
        const want = readPkg(std).scripts?.verify;
        if (!verify || !want || !onVitePlus(pkg)) return;
        const file = join(dir, "vite.config.ts");
        const kit = onSvelteKit(pkg);
        if (verify === want || verify === BAILING) {
          const vite = read(file);
          const edited = withCached(vite, allFor(pkg), kit);
          if (vite && edited !== vite) writeFileSync(file, edited);
          if (verify === BAILING)
            writePkg(dir, { ...pkg, scripts: { ...pkg.scripts, verify: want } });
          return;
        }
        // prose's chain is its own, so its `verify` is left as it is.
        if (pkg.name === PROSE) return;
        const { kept, own, late } = chain(verify);
        const site: Record<string, string> = steps(verify).includes("pnpm prose build")
          ? { site: standardScripts.site ?? "prose build" }
          : {};
        if (own.length || late.length) {
          pkg.scripts = { ...pkg.scripts, ...site, verify: kept.join(" && ") };
          return writePkg(dir, pkg);
        }
        const vite = read(file);
        if (!vite) return;
        const edited = withVerify(
          vite,
          kept.map((step) => step.slice(5)),
          kit,
        );
        if (edited === vite) return;
        writeFileSync(file, edited);
        pkg.scripts = { ...pkg.scripts, ...site, verify: want };
        writePkg(dir, pkg);
      },
    },
  },
  {
    id: "scripts-prose",
    check: ({ pkg }) => {
      const prose = pkg.scripts?.prose;
      // prose's own repository runs its command line from source.
      if (!prose || pkg.name === PROSE) return undefined;
      return drifted([
        ...(prose === "prose" ? [] : [`prose is ${prose}, not prose`]),
        ...(pkg.scripts?.outline === OUTLINE
          ? ["has an outline script, which `pnpm prose outline` replaces"]
          : []),
      ]);
    },
    fix: {
      in: "files",
      apply: (dir, std) => {
        setScript(dir, std, "prose", (pkg) => pkg.name !== PROSE);
        const pkg = readPkg(dir);
        if (pkg.scripts?.outline !== OUTLINE) return;
        delete pkg.scripts.outline;
        writePkg(dir, pkg);
      },
    },
  },
  {
    id: "scripts-preview",
    check: ({ pkg }) => {
      const preview = pkg.scripts?.preview;
      if (!preview) return undefined;
      if (!pkg.private) return drifted(["has a preview script, which is a site's"]);
      const want = apart(pkg, "preview", standardScripts.preview ?? "vp preview");
      return drifted(preview === want ? [] : [`preview is ${preview}, not ${want}`]);
    },
  },
  {
    id: "scripts-sveltekit",
    check: ({ pkg, files }) => {
      if (!onSvelteKit(pkg)) return undefined;
      const drift = SVELTEKIT_SCRIPTS.filter(
        (name) => pkg.scripts?.[name] && !pkg.scripts[name].startsWith(`${sveltekitOut(name)} `),
      ).map(
        (name) =>
          `${name} doesn't start with ${sveltekitOut(name)}, so it writes where check reads`,
      );
      if (!files["vite.config.ts"]?.includes("process.env.SVELTEKIT_OUT_DIR"))
        drift.push("vite.config.ts doesn't set outDir from process.env.SVELTEKIT_OUT_DIR");
      if (!pinsRootDirs(files["vite.config.ts"] ?? ""))
        drift.push(
          "vite.config.ts doesn't pin rootDirs in sveltekit's typescript.config, so each task rewrites the shared tsconfig",
        );
      if (!preparesSync(pkg))
        drift.push(
          "prepare doesn't run svelte-kit sync, so tasks may write the shared tsconfig together",
        );
      return drifted(drift);
    },
    fix: {
      in: "files",
      apply: (dir) => {
        const pkg = readPkg(dir);
        if (!onSvelteKit(pkg)) return;
        for (const name of SVELTEKIT_SCRIPTS) {
          const script = pkg.scripts?.[name];
          if (script && !script.startsWith(`${sveltekitOut(name)} `))
            pkg.scripts = { ...pkg.scripts, [name]: `${sveltekitOut(name)} ${script}` };
        }
        if (!preparesSync(pkg)) {
          const prepare = ["svelte-kit sync", pkg.scripts?.prepare].filter(Boolean).join(" && ");
          pkg.scripts = { ...pkg.scripts, prepare };
        }
        writePkg(dir, pkg);
        const file = join(dir, "vite.config.ts");
        const vite = existsSync(file) ? readFileSync(file, "utf8") : "";
        if (vite && !pinsRootDirs(vite)) writeFileSync(file, withRootDirs(vite));
      },
    },
  },
  {
    id: "scripts-pnpm-names",
    check: ({ pkg }) =>
      drifted(
        PNPM_COMMANDS.filter((name) => pkg.scripts?.[name]).map(
          (name) => `has a ${name} script, which pnpm ${name} never runs`,
        ),
      ),
  },
  commandScript("scripts-pr", "pr"),
  commandScript("scripts-gone", "gone"),
  commandScript("scripts-craftz", "craftz"),
  /** @prose
   * # ship
   *
   * A static site's `ship` names the folder it uploads, as `craftz deploy .prose`, like
   * `cf deploy ./dist`. An app's is `craftz deploy` alone, since cf reads the Build Output its build wrote.
   * The fix writes the folder the site serves, from `ship` or from a config not yet moved.
   */
  {
    id: "scripts-ship",
    check: ({ pkg, worker: site }) => {
      const ship = pkg.scripts?.ship;
      // A site without one is scripts-required's, and a folder with no site has nothing to ship.
      if (!site || !ship) return undefined;
      if (site.deploys === "static" && !site.directory) {
        return drifted([`ship is ${ship}, which names no folder, as in craftz deploy dist`]);
      }
      const want = shipFor(pkg, site);
      return drifted(ship === want ? [] : [`ship is ${ship}, not ${want}`]);
    },
    fix: {
      in: "files",
      apply: (dir) => {
        const pkg = readPkg(dir);
        const site = workerIn(dir);
        if (!site || (site.deploys === "static" && !site.directory)) return;
        pkg.scripts = { ...pkg.scripts, ship: shipFor(pkg, site) };
        writePkg(dir, pkg);
      },
    },
  },
];
