/** @prose
 * # Verify's output
 *
 * In a terminal, `verify`'s output shows as it runs. Anywhere else `pr` saves it to a file, and
 * prints it only when `verify` fails, followed by the file's path.
 *
 * An agent reads the last few lines of a command. In a month of session logs, nine `pr` runs in ten
 * were cut to those, four lines at the median. `verify` prints every slow test and built file, so
 * 89 of 112 failures showed no cause there, and 82 times the next command ran the checks again to
 * find it. Now a pass leaves only `pr`'s own lines, and a failure ends by saying where to look.
 *
 * A warning that doesn't fail `verify` goes unprinted too. In 439 passing runs, the only ones were
 * warnings a repository already held with a reason. Picking the failing task out of the output is
 * out of scope, since it would match the text of Vite+'s report.
 *
 * It's a module of its own, apart from [pr.ts](pr.ts), so its test loads only this and not the
 * rules `pr` runs.
 */
import { spawnSync } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { join } from "node:path";
import { finding } from "@amitkaps/markz/rules";
import { step } from "./gone.ts";
import { discard, temporary } from "./temp.ts";

/** Runs `command`, which is `verify`. Its output shows as it comes when `live`, and otherwise only
 *  if it fails, ending with the file it's saved in. */
export function quietly(
  [command, ...args]: [string, ...string[]],
  live = process.stdout.isTTY,
): void {
  if (live) {
    step(command, ...args);
    return;
  }
  const dir = temporary("craftz-verify-");
  const log = join(dir, "output.log");
  const file = openSync(log, "w");
  const { status, error } = spawnSync(command, args, { stdio: ["ignore", file, file] });
  closeSync(file);
  if (error) throw error;
  if (status === 0) {
    discard(dir);
    return;
  }
  // `cat` has written all of it when this goes on. A long write from here could be cut by the exit.
  step("cat", log);
  const ran = [command, ...args].join(" ");
  const message = `\`${ran}\` failed. Its output is above and in ${log}, so read that rather than run it again`;
  console.error(finding({ tool: "craftz", level: "error", message }));
  process.exit(1);
}
