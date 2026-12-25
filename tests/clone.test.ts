/** @prose
 * # The clone's test
 *
 * What a failed step leaves by hand is read from the lint run again as JSON. On a SvelteKit
 * repository, that run gets the variable its `check` sets, or it reports the tsconfig's content
 * mapper as an error the repository doesn't have. A candidate run for 0.44.0 listed one.
 */
import { expect, test } from "vite-plus/test";
import { findings } from "../src/clone.ts";
import { mapperProject } from "./mapper.ts";

test("a failed lint is read again with the content mappers it ran with", async () => {
  const { dir } = mapperProject("debugger;\n");
  const failed = { stdout: "Found 1 error and 0 warnings in 1 file (1.0s, 8 threads)\n" };
  const found = await findings(failed, dir);
  expect(found).toContain("no-debugger: a.ts:1");
  // The refusal to run the mapper points at the tsconfig. The mapper's own failure to start, once
  // it runs, has no line, since it only leaves a file and doesn't answer.
  expect(found).not.toContain("tsconfig-error: tsconfig.json:1");
}, 20_000);
