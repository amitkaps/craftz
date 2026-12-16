/** @prose
 * # New
 *
 * Starts a repository that follows the rules from its first commit. It writes the folder in the
 * current one, formatted, then installs, writes the outline, makes the first commit and runs
 * `verify`, so what it hands over already passes.
 *
 * The commit comes first, since a prose site builds from one. [starter.ts](starter.ts) says what it
 * writes.
 *
 * What it starts is two of [the axes](../docs/design.md#axes): `--package` publishes it to npm, and
 * `--site` deploys a static site to Cloudflare. Either, both or neither, which is scripts run on a
 * laptop. A site alone is Vite's, from an `index.html`, and a package's site is the repository read
 * as prose, since `vp pack` writes Vite's `dist`. An app starts from base instead. The other two
 * axes are flags of their own. `--private` makes the GitHub repository private, which keeps it off
 * craftz's list, and `--internal` puts a site behind Cloudflare Access, which its config then says.
 *
 * `--push` also creates the repository on GitHub, pushes the first commit and writes its GitHub
 * settings, as `craftz settings` does. That first push is the only one to `main` the rules allow,
 * since the branch rules aren't on yet. Its settings include the topic `craftz`, so align finds it.
 * What's left is printed at the end: the Worker, Access or npm's setup, which have no API to do
 * them from here.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { type Parsed } from "./args.ts";
import { OWNER } from "./reference.ts";
import { writeSettings } from "./apply.ts";
import { writeOutline } from "./gone.ts";
import { type NewRepo, type Start, write } from "./starter.ts";
import { type Run } from "./upgrade.ts";

/** @prose
 * # A trial
 *
 * After the files, a new repository installs, writes its outline, makes its first commit and runs
 * `verify`. `create` is those steps, for `new` and for [align](align.ts)'s candidate run.
 *
 * The candidate run hands it a packed craftz, which it adds in place of npm's, so the trial
 * verifies against the release it's trying rather than the one already out. It writes in the
 * run's own folder, never inside the checkout, so nothing is left to remove.
 */
export async function create(dir: string, repo: NewRepo, run: Run, craftz?: string): Promise<void> {
  await write(dir, repo);
  await (craftz
    ? run("pnpm", "add", "--save-dev", "--save-exact", craftz)
    : run("pnpm", "install"));
  writeOutline(dir);
  await run("git", "add", "-A");
  await run("git", "commit", "-q", "-m", `Start ${repo.name} from craftz's rules`);
  await run("pnpm", "run", "verify");
}

/** `craftz new`'s arguments, once they're checked. */
type Asked = NewRepo & { push: boolean };

/** What's wrong with `--site` and `--internal`, or nothing. */
function siteProblem(site: string | undefined, start: Start): string | undefined {
  if (site === "app")
    return "An app starts from base, a SvelteKit site on Cloudflare, not from new.";
  if (site !== undefined && site !== "static") return `--site takes static, not ${site}.`;
  if (start.internal && !start.site) {
    return "--internal is for a site, since it puts the site behind Cloudflare Access.";
  }
  return undefined;
}

/** `craftz new`'s arguments, or its usage with what's wrong under it. */
export function asked(input: Parsed): Asked | string {
  const description = input.text("description");
  // `--site` names the deploy axis, and `static` is the one site `new` starts.
  const site = input.text("site");
  const start: Start = {
    package: input.flag("package"),
    site: site !== undefined,
    private: input.flag("private"),
    internal: input.flag("internal"),
  };
  const [name] = input.words;
  const problem = siteProblem(site, start);
  const named = name !== undefined && /^[a-z][a-z0-9-]*$/.test(name) && input.words.length === 1;
  if (named && description && !problem) {
    return { name, description, push: input.flag("push"), start };
  }
  return [
    'Usage: craftz new <name> [--package] [--site static] [--private] [--internal] --description "What it is, in a sentence." [--push]',
    "With neither --package nor --site, it's scripts run on a laptop.",
    ...(problem ? [problem] : []),
  ].join("\n");
}

/** What's left to do by hand for a repository `new` started, and pushed or not. */
export function stillToDo(name: string, start: Start, pushed: boolean): string[] {
  const left: string[] = [];
  if (!pushed) {
    left.push(`Create ${OWNER}/${name} on GitHub, push main, then run craftz settings in it.`);
  }
  if (start.private) {
    left.push(
      `It's private, so craftz doesn't list it. Check it with craftz check and craftz settings --check in it.`,
    );
  }
  if (start.site) {
    left.push(
      `Connect the Worker "${name}" to the repository, then run craftz settings in it to write its build settings.`,
    );
  }
  if (start.internal) {
    left.push(
      `Add an Access application for ${name}.amitkaps.com, with a policy that lets in only who it's for.`,
    );
  }
  if (start.package && start.private) {
    left.push(
      "Its release workflow publishes with provenance, which npm takes only from a public repository. Make the repository public, or take --provenance out of the workflow's copy and say why in its docs.",
    );
  }
  if (start.package) {
    left.push(
      'Publish the first version by hand, then add the trusted publisher on npmjs.com, as "Setting up a new package" in craftz\'s rules says.',
    );
  }
  return left;
}

/** Starts a repository from `craftz new`'s arguments, in a folder of the current one. */
export async function start(input: Parsed): Promise<void> {
  const args = asked(input);
  if (typeof args === "string") {
    console.error(args);
    process.exit(1);
  }
  const { name, description, push, start } = args;
  const dir = join(process.cwd(), name);
  const run = (command: string, ...a: string[]): void => {
    execFileSync(command, a, { cwd: dir, stdio: "inherit" });
  };
  await create(dir, { name, description, start }, async (command, ...a) => run(command, ...a));

  if (push) {
    run(
      "gh",
      "repo",
      "create",
      `${OWNER}/${name}`,
      start.private ? "--private" : "--public",
      "--source",
      ".",
      "--push",
      "--description",
      description,
    );
    const settings = await writeSettings({ repo: name, pkg: { private: !start.package } }, true);
    for (const line of settings.filter((it) => !it.fixed)) console.log(line.text);
  }

  console.log(`\n✓ ${dir}\n\nStill to do:`);
  for (const step of stillToDo(name, start, push)) console.log(`- ${step}`);
}
