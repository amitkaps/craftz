/** @prose
 * # The held tools' test
 *
 * npm and nodejs.org are stood in for here. pnpm, the Node floor and a beta are listed when a
 * newer version exists, left out when they're current, and named when they can't be compared.
 * Taking one writes it everywhere the reference states it, and the cloud setup script's own
 * versions are run as bash after the take.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import {
  HELD_BY_HAND,
  type Latest,
  chosen,
  heldTools,
  later,
  newerTools,
  setupTaking,
  taking,
} from "../src/held.ts";
import { tmp } from "./temp.ts";

const reference = {
  devEngines: {
    packageManager: { name: "pnpm", version: "12.16.1" },
    runtime: { version: ">=26.13.0" },
  },
  devDependencies: { cf: "1.0.0-beta.21", "vite-plus": "1.5.0" },
};

const versions =
  (known: Record<string, string>): Latest =>
  async (name) =>
    known[name];

test("a newer pnpm, Node and beta build are listed", async () => {
  const found = await heldTools(
    reference,
    versions({ pnpm: "12.18.0", node: "26.14.0", cf: "1.0.0-beta.28" }),
  );
  expect(found).toEqual([
    "pnpm 12.18.0, from 12.16.1",
    "node 26.14.0, from 26.13.0",
    "cf 1.0.0-beta.28, from 1.0.0-beta.21",
  ]);
});

test("a tool at its newest version isn't listed", async () => {
  const found = await heldTools(
    reference,
    versions({ pnpm: "12.16.1", node: "26.13.0", cf: "1.0.0-beta.21" }),
  );
  expect(found).toEqual([]);
});

test("a tool that couldn't be read is named, not skipped", async () => {
  const found = await heldTools(reference, versions({ pnpm: "12.16.1", cf: "1.0.0-beta.21" }));
  expect(found).toEqual(["node wasn't checked, since no version was read"]);
});

test("a release of a beta is left to the libraries' majors", async () => {
  const found = await heldTools(
    reference,
    versions({ pnpm: "12.16.1", node: "26.13.0", cf: "1.0.0" }),
  );
  expect(found).toEqual([]);
});

test("versions compare by their numbers, and a tag's number counts", () => {
  expect(later("12.18.0", "12.9.0")).toBe(true);
  expect(later("1.0.0-beta.28", "1.0.0-beta.21")).toBe(true);
  expect(later("1.0.0-beta.9", "1.0.0-beta.10")).toBe(false);
});

// pnpm 12's `outdated` lists both as dev dependencies, and updating one rewrites a floor as an exact
// version, so `bump` skips what `heldTools` lists.
test("the tools bump never updates are the ones heldTools lists", async () => {
  const listed = await heldTools(
    reference,
    versions({ pnpm: "99.0.0", node: "99.0.0", cf: "1.0.0-beta.21" }),
  );
  expect([...HELD_BY_HAND].sort()).toEqual(listed.map((line) => line.split(" ")[0]!).sort());
});

test("taking a tool writes it everywhere the reference states it, and nothing else", async () => {
  const newer = await newerTools(
    reference,
    versions({ pnpm: "12.18.0", node: "26.14.0", cf: "1.0.0-beta.28" }),
  );
  const pkg = {
    ...reference,
    engines: { node: ">=26.13.0" },
    packageManager: "pnpm@12.16.1",
  };
  expect(taking(pkg, chosen(newer, ["pnpm", "node"]))).toEqual({
    devEngines: {
      packageManager: { name: "pnpm", version: "12.18.0" },
      runtime: { version: ">=26.14.0" },
    },
    devDependencies: { cf: "1.0.0-beta.21", "vite-plus": "1.5.0" },
    engines: { node: ">=26.14.0" },
    packageManager: "pnpm@12.18.0",
  });
  expect(taking(pkg, chosen(newer, ["cf"])).devDependencies).toEqual({
    cf: "1.0.0-beta.28",
    "vite-plus": "1.5.0",
  });
});

test("a tool named to take with no newer version stops the run, saying why", async () => {
  const newer = await newerTools(reference, versions({ pnpm: "12.18.0", node: "26.13.0" }));
  expect(() => chosen(newer, ["node"])).toThrow("node has no newer version to take");
  expect(() => chosen(newer, ["vite"])).toThrow("vite isn't a tool bump takes by name");
});

test("the cloud setup script falls back to the versions taken", async () => {
  const script = join(import.meta.dirname, "..", "reference", "cloud-setup.sh");
  const newer = await newerTools(
    reference,
    versions({ pnpm: "99.1.0", node: "99.2.0", cf: "1.0.0-beta.21" }),
  );
  const copy = join(tmp("craftz-setup-"), "cloud-setup.sh");
  writeFileSync(copy, setupTaking(readFileSync(script, "utf8"), newer));
  // A reference that can't be fetched leaves the script on its own versions.
  const printed = execFileSync("bash", [copy], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, CRAFTZ_SETUP_PRINT: "1", CRAFTZ_REFERENCE: "file:///nowhere" },
  });
  expect(printed.trim().split("\n").at(-1)).toBe("99.2.0 99.1.0");
});
