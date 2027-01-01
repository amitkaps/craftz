/** @prose
 * # Where a repository departs from the rules
 *
 * `craftz.config.ts` says where a repository departs from craftz's rules. `hold` names each rule a
 * tool keeps it from, with the reason, and `codeHealth` counts the places past each code-health
 * target and each doubling of it. A repository that departs from nothing has no file.
 *
 * Both were in `package.json` once. But a change there reads as a dependency or a release to the
 * tools that watch it, like Vitest's `forceRerunTriggers` and a workflow's `paths`. So a change
 * that lowered the record ran every test. Nothing a test or a build loads reads this file.
 *
 * It's read by parsing, never by running it, so it holds only literals. A value worked out in code
 * would be left out without a word, so a file with one can't be read, and `check` says so.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Node, exported, literal, nodeIn, nodes, properties } from "./config.ts";
import { withValues, withWhole, withoutKey } from "./edit.ts";
import { readPkg } from "./reference.ts";
import { keyed, written } from "./ruled.ts";
import { writePkg } from "./rules/shared.ts";
import type { Departures } from "./types.ts";
import { isRecord } from "./shape.ts";

export const DEPARTURES = "craftz.config.ts";

const KEYS = ["hold", "codeHealth"];

// Whether a node is a literal, or an array or object of them all the way down.
function plain(node: Node | undefined): boolean {
  if (!node) return false;
  if (node.type === "Literal") return true;
  if (node.type === "ArrayExpression") {
    // A gap, as in `[1, , 2]`, is no node, so the array isn't written out.
    const elements = node["elements"];
    const held = nodes(elements);
    return Array.isArray(elements) && held.length === elements.length && held.every(plain);
  }
  if (node.type !== "ObjectExpression") return false;
  const all = nodes(node["properties"]);
  const named = properties(node);
  return all.length === named.length && named.every((it) => plain(nodeIn(it, "value")));
}

/** What a `craftz.config.ts` states, or why it can't be read. A file that's missing or blank,
 *  which is how the survey reads a missing one, states nothing. */
export function departuresIn(text: string | undefined): Departures | string {
  if (!text?.trim()) return {};
  const object = exported(text);
  const value = literal(object);
  if (!object || !isRecord(value)) return `${DEPARTURES} doesn't export an object`;
  if (!plain(object))
    return `${DEPARTURES} holds a value that isn't written out, which can't be read`;
  const other = Object.keys(value).find((key) => !KEYS.includes(key));
  if (other) return `${DEPARTURES} has ${keyed(other)}, which isn't one of ${KEYS.join(", ")}`;
  const { hold } = value;
  if (hold !== undefined) {
    const valid =
      typeof hold === "object" &&
      hold !== null &&
      !Array.isArray(hold) &&
      Object.values(hold).every((reason) => typeof reason === "string" && reason.trim());
    if (!valid) return `${DEPARTURES}'s hold isn't each rule's id with its reason`;
  }
  return value;
}

/** The file for `departures`, laid out as oxfmt lays it out, with the summary every file opens
 *  with. */
export function departuresText(departures: Departures): string {
  const lines = [
    "/** @prose",
    " * # Departures",
    " *",
    " * Where this repository departs from craftz's rules, as `craftz rules holds` says.",
    " */",
    "export default {",
  ];
  for (const [key, value] of Object.entries(departures)) {
    if (!isRecord(value)) continue;
    lines.push(`  ${keyed(key)}: {`);
    for (const [inner, it] of Object.entries(value)) {
      lines.push(`    ${keyed(inner)}: ${written(it)},`);
    }
    lines.push("  },");
  }
  lines.push("};", "");
  return lines.join("\n");
}

/** The departures in `dir`, or why they can't be read. */
export const departuresAt = (dir: string): Departures | string => {
  const file = join(dir, DEPARTURES);
  return departuresIn(existsSync(file) ? readFileSync(file, "utf8") : undefined);
};

/** Sets each of `values` in `dir`'s `craftz.config.ts`, keeping what else it says, or writes the
 *  file where there's none. A hold in `renamed` loses its old id first. The code-health record is
 *  written whole, so a band that's down to none goes, and a hold is only ever added. */
export function setDepartures(dir: string, values: Departures, renamed: string[] = []): void {
  const file = join(dir, DEPARTURES);
  if (!existsSync(file)) {
    writeFileSync(file, departuresText(values));
    return;
  }
  const before = readFileSync(file, "utf8");
  const { codeHealth, ...rest } = values;
  const set = withValues(
    renamed.reduce((it, id) => withoutKey(it, ["hold", id]), before),
    rest,
  );
  const text = codeHealth === undefined ? set : withWhole(set, "codeHealth", codeHealth);
  if (text !== before) writeFileSync(file, text);
}

/** Moves the `craftz` key a `package.json` held into `craftz.config.ts`, where there's one. */
export function moveDepartures(dir: string): void {
  const pkg = readPkg(dir);
  if (pkg.craftz === undefined) return;
  setDepartures(dir, pkg.craftz);
  delete pkg.craftz;
  writePkg(dir, pkg);
}
