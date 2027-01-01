/** @prose
 * # Reading a config
 *
 * The rules read `vite.config.ts`, `tsconfig.json` and `cloudflare.config.ts` by parsing them,
 * with the oxc parser Vite+ ships. So a value is found by where it sits in the config, not by how
 * the file is laid out. A key in a comment isn't read, and neither is one with the same name under another key.
 *
 * Nothing is run. A config is code, and loading it as Vite does takes about half a second and
 * runs its plugins, where parsing takes a millisecond. So only what's written as a literal is
 * read, and a value the config works out, like a call or a variable, reads as `undefined`.
 *
 * The parser is required when a config is first parsed, not imported, since `pr`, `gone` and
 * `status` read no config. It comes from `vite/rolldown/utils`, the Vite that `vite-plus` depends
 * on, which loads in 30 ms. `vite-plus`'s own entry exports it too, but loads all of Vite+ in 190
 * ms, which was a sixth of every `craftz check`. `oxc-parser` is another 5 MB in every install,
 * for a parser every repository already has.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { isRecord, textIn } from "./shape.ts";

/** A node of the tree oxc parses, with its place in the text. */
export interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

type Parse = (file: string, text: string) => { program: Node; errors: unknown[] };
let parseSync: Parse | undefined;

function parser(): Parse {
  const vitePlus = createRequire(createRequire(import.meta.url).resolve("vite-plus"));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a required module has no types
  const utils = vitePlus("vite/rolldown/utils") as { parseSync: Parse };
  return utils.parseSync;
}

/** The program in `text`, or `undefined` where it doesn't parse. */
export function parsed(text: string): Node | undefined {
  parseSync ??= parser();
  const { program, errors } = parseSync("config.ts", text);
  return errors.length ? undefined : program;
}

const isNode = (value: unknown): value is Node =>
  isRecord(value) &&
  typeof value["type"] === "string" &&
  typeof value["start"] === "number" &&
  typeof value["end"] === "number";

/** The nodes in a list. A gap in an array, as in `[1, , 2]`, is no node, so it's passed over. */
export const nodes = (value: unknown): Node[] =>
  Array.isArray(value) ? value.filter((it) => isNode(it)) : [];

/** The node at `key`, like a call's `callee`, or `undefined` where there's none. */
export function nodeIn(node: Node | undefined, key: string): Node | undefined {
  const value = node?.[key];
  return isNode(value) ? value : undefined;
}

/** The object a config exports, as in `export default defineConfig({…})` or `{…}`. */
export function exported(text: string): Node | undefined {
  const body = nodes(parsed(text)?.["body"]);
  const statement = body.find((node) => node.type === "ExportDefaultDeclaration");
  let value = nodeIn(statement, "declaration");
  if (value?.type === "CallExpression") value = nodes(value["arguments"])[0];
  return value?.type === "ObjectExpression" ? value : undefined;
}

export const keyOf = (property: Node): unknown => {
  const key = nodeIn(property, "key");
  if (property["computed"]) return undefined;
  const name: unknown = key?.["name"] ?? key?.["value"];
  // A number as a key is its string, as JavaScript reads `{ 20: 1 }`, so a path finds it.
  return typeof name === "number" ? String(name) : name;
};

/** The properties an object node holds, by name. A spread or a computed key is passed over. */
export const properties = (object: Node | undefined): Node[] =>
  nodes(object?.["properties"]).filter((it) => it.type === "Property" && keyOf(it) !== undefined);

/** The value at a path of keys in an object node, like `["lint", "options"]`. */
export function at(object: Node | undefined, path: string[]): Node | undefined {
  let node = object;
  for (const key of path) {
    if (node?.type !== "ObjectExpression") return undefined;
    node = nodeIn(
      properties(node).find((it) => keyOf(it) === key),
      "value",
    );
  }
  return node;
}

/** A node's value, where it's a literal, an array or an object of them, and `undefined` where
 *  it isn't. Inside an array or an object, a value that isn't read is left out. */
export function literal(node: Node | undefined): unknown {
  if (!node) return undefined;
  switch (node.type) {
    case "Literal": {
      const regex = node["regex"];
      if (!isRecord(regex)) return node["value"];
      return new RegExp(textIn(regex, "pattern"), textIn(regex, "flags"));
    }
    case "ArrayExpression":
      return nodes(node["elements"])
        .map(literal)
        .filter((it) => it !== undefined);
    case "ObjectExpression":
      return Object.fromEntries(
        properties(node)
          .map((it) => [keyOf(it), literal(nodeIn(it, "value"))])
          .filter(([, value]) => value !== undefined),
      );
    default:
      return undefined;
  }
}

/** Every node under `node`, itself first, in the order they're written. */
export function within(node: Node): Node[] {
  const children = Object.values(node).flatMap((value) =>
    nodes(Array.isArray(value) ? value : [value]),
  );
  return [node, ...children.flatMap(within)];
}

/** The object a config passes to a call of `name`, like `sveltekit({…})`, wherever it's made. */
export function passedTo(text: string, name: string): Node | undefined {
  const program = parsed(text);
  const call = (program ? within(program) : []).find(
    (node) => node.type === "CallExpression" && nodeIn(node, "callee")?.["name"] === name,
  );
  const first = nodes(call?.["arguments"])[0];
  return first?.type === "ObjectExpression" ? first : undefined;
}

/** The value at a path of keys in the object a config exports. */
export const valueAt = (text: string, path: string[]): unknown => literal(at(exported(text), path));

/** The value of a JSON file that allows comments and trailing commas, like `tsconfig.json`, or
 *  `undefined` where it isn't one. */
export function jsonc(text: string): unknown {
  const object = exported(`export default ${text}`);
  return object ? literal(object) : undefined;
}

/** @prose
 * # A list of strings a config writes
 *
 * Some reads need a list whole, like the files a lint leaves out, where a missing entry would
 * measure a file left out on purpose. `literal` drops what it can't read, so it can't say a list
 * is whole. `writtenStrings` reads one only where every entry is a string the file itself writes.
 *
 * An entry may be a string, or a spread of a list. A list may be written in place, or be a `const`
 * the file declares at its top, written the same way, with `as const` or not. A list whose name is
 * also read as an object, as in `list.push(…)`, could change after it's written, so it isn't read.
 * A list may also be imported by name from a `.ts` file beside the config, as a long config moves
 * a list out to stay under its line limit. That file is read the same way, and the list must be a
 * `const` it exports. Anything else, like a package's import, a call or a spread of the config,
 * reads as `undefined`. The caller then loads the config to know.
 */
type Consts = Map<string, Node>;

// A program, the file it was read from, and its top-level consts, which an import is read through.
type Module = { program: Node; file: string | undefined; consts: Consts };

const moduleOf = (program: Node, file: string | undefined): Module => ({
  program,
  file,
  consts: constsOf(program),
});

// The list `name` names where the module imports it by name from a relative `.ts` file, read in
// that file, or `undefined` where it isn't imported so, or the file can't be read.
function imported(module: Module, name: string, seen: string[]): string[] | undefined {
  if (!module.file) return undefined;
  for (const statement of nodes(module.program["body"])) {
    if (statement.type !== "ImportDeclaration" || statement["importKind"] === "type") continue;
    const source = String(nodeIn(statement, "source")?.["value"]);
    if (!source.startsWith(".") || !source.endsWith(".ts")) continue;
    const specifier = nodes(statement["specifiers"]).find(
      (it) => it.type === "ImportSpecifier" && nodeIn(it, "local")?.["name"] === name,
    );
    if (!specifier) continue;
    const from = join(dirname(module.file), source);
    const program = existsSync(from) ? parsed(readFileSync(from, "utf8")) : undefined;
    const exported = String(nodeIn(specifier, "imported")?.["name"]);
    if (!program || !exportsConst(program, exported)) return undefined;
    return strings(
      { type: "Identifier", start: 0, end: 0, name: exported },
      moduleOf(program, from),
      [...seen, `${from}#${exported}`],
    );
  }
  return undefined;
}

// Whether the program exports `name` as a `const` it declares.
const exportsConst = (program: Node, name: string): boolean =>
  nodes(program["body"]).some((statement) => {
    const declared = nodeIn(statement, "declaration");
    return (
      statement.type === "ExportNamedDeclaration" &&
      declared?.type === "VariableDeclaration" &&
      declared["kind"] === "const" &&
      nodes(declared["declarations"]).some((it) => nodeIn(it, "id")?.["name"] === name)
    );
  });

// The `const`s the program declares at its top, exported or not, by name.
function constsOf(program: Node): Consts {
  const consts: Consts = new Map();
  for (const statement of nodes(program["body"])) {
    const declared = nodeIn(statement, "declaration") ?? statement;
    if (declared.type !== "VariableDeclaration" || declared["kind"] !== "const") continue;
    for (const it of nodes(declared["declarations"])) {
      const id = nodeIn(it, "id");
      const init = nodeIn(it, "init");
      if (id?.type === "Identifier" && init) consts.set(String(id["name"]), init);
    }
  }
  return consts;
}

// Whether `name` is read as an object anywhere, as in `name.push(…)` or `name[0] = …`.
const changeable = (program: Node, name: string): boolean =>
  within(program).some(
    (node) => node.type === "MemberExpression" && nodeIn(node, "object")?.["name"] === name,
  );

// The strings a list node holds, or `undefined` where the file alone can't say.
function strings(node: Node | undefined, module: Module, seen: string[]): string[] | undefined {
  if (node?.type === "TSAsExpression" || node?.type === "TSSatisfiesExpression")
    return strings(nodeIn(node, "expression"), module, seen);
  if (node?.type === "Identifier") {
    const name = String(node["name"]);
    const init = module.consts.get(name);
    if (seen.includes(name) || changeable(module.program, name)) return undefined;
    if (!init) return imported(module, name, seen);
    return strings(init, module, [...seen, name]);
  }
  const elements = node?.["elements"];
  if (node?.type !== "ArrayExpression" || !Array.isArray(elements)) return undefined;
  const entries = elements.map((it) => entry(it, module, seen));
  return entries.every((it) => it !== undefined) ? entries.flat() : undefined;
}

// The strings one entry of a list adds. A gap is no string, so a list with one isn't whole.
function entry(it: unknown, module: Module, seen: string[]): string[] | undefined {
  if (!isNode(it)) return undefined;
  if (it.type === "SpreadElement") return strings(nodeIn(it, "argument"), module, seen);
  return it.type === "Literal" && typeof it["value"] === "string" ? [it["value"]] : undefined;
}

// Whether an object node is written whole, with no spread and no computed key.
const whole = (object: Node | undefined): boolean =>
  object?.type === "ObjectExpression" &&
  nodes(object["properties"]).every((it) => it.type === "Property" && keyOf(it) !== undefined);

/** The strings in the list at `path` of the object a config exports, `[]` where the config
 *  writes none, and `undefined` where only loading the config can say. `file` is where the text
 *  was read, which a relative import is read beside. */
export function writtenStrings(text: string, path: string[], file?: string): string[] | undefined {
  const program = parsed(text);
  let node = exported(text);
  if (!program) return undefined;
  for (const key of path) {
    if (!whole(node)) return undefined;
    const next = at(node, [key]);
    if (!next) return [];
    node = next;
  }
  return strings(node, moduleOf(program, file), []);
}
