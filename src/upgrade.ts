/** @prose
 * # Upgrade
 *
 * `craftz upgrade` moves a repository to the latest craftz on npm. It adds that version, exactly,
 * and runs its `craftz fix`, so the rules a repository is fixed to are the ones it moves to. Then
 * it installs what the fix moved, and writes the format. It ends with `craftz check`, which says
 * what's left to do by hand.
 *
 * The fix runs as its own process, from the version just added, not the one that started the
 * upgrade. So a repository on an older craftz gets the newer one's fixes, and so does
 * [align](align.ts), which runs these steps in a clone of each repository.
 *
 * The fix runs twice, with an install after each. A fix that reads an installed tool, as code
 * health reads `vite.config.ts` with Vite+'s own reader, first runs against the tool the fix is
 * moving. The second runs against the new one, and changes nothing where the first had all it
 * needed.
 *
 * align can hand it a packed craftz in place of npm's, to try a release before it's out. The
 * fix pins craftz to its own version, which for a packed one is the version already on npm. So
 * the tarball is added again after each fix, or the install brings npm's back, and `verify` runs
 * the release instead of the candidate.
 *
 * craftz itself isn't upgraded this way, since it checks itself from source. `pnpm bump` moves its
 * reference instead.
 */
import { CRAFTZ } from "./reference.ts";

/** Runs a command in the repository, and fails when it does. */
export type Run = (command: string, ...args: string[]) => Promise<unknown>;

/** Adds the latest craftz, or the one given, runs its fix, installs and writes the format. */
export async function upgrade(run: Run, craftz = `${CRAFTZ}@latest`): Promise<void> {
  const install = () =>
    craftz.endsWith(".tgz")
      ? run("pnpm", "add", "--save-dev", "--save-exact", craftz)
      : run("pnpm", "install");
  await run("pnpm", "add", "--save-dev", "--save-exact", craftz);
  for (let pass = 0; pass < 2; pass++) {
    // fix exits 1 when something's left to do by hand, which the check after says.
    await run("pnpm", "exec", "craftz", "fix").catch(() => undefined);
    await install();
  }
  await run("pnpm", "run", "fix");
}
