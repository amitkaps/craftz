/** @prose
 * # The upgrade's test
 *
 * `upgrade`'s steps are recorded, not run. A fix that reads an installed tool runs once against the
 * old one, so `craftz fix` runs again after the install that brings what it moved. A packed craftz is
 * added after each fix, since the fix pins npm's in its place.
 */
import { expect, test } from "vite-plus/test";
import { upgrade } from "../src/upgrade.ts";

const steps = async (craftz?: string): Promise<string[]> => {
  const ran: string[] = [];
  await upgrade(async (...command) => ran.push(command.join(" ")), craftz);
  return ran;
};

test("craftz fix runs again once what it moved is installed", async () => {
  expect(await steps("@amitkaps/craftz@latest")).toEqual([
    "pnpm add --save-dev --save-exact @amitkaps/craftz@latest",
    "pnpm exec craftz fix",
    "pnpm install",
    "pnpm exec craftz fix",
    "pnpm install",
    "pnpm run fix",
  ]);
});

test("a packed craftz is added again after each fix", async () => {
  const add = "pnpm add --save-dev --save-exact craftz.tgz";
  expect(await steps("craftz.tgz")).toEqual([
    add,
    "pnpm exec craftz fix",
    add,
    "pnpm exec craftz fix",
    add,
    "pnpm run fix",
  ]);
});
