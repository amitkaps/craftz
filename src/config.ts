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
 * `vite-plus` is required when a config is first parsed, not imported, since loading it takes a
 * quarter of a second, and `pr`, `gone` and `status` read no config. Its own entry is the only
 * one that exports the parser. `oxc-parser` would load faster, but it's another 5 MB in every
 * install, for a parser every repository already has.
 */
import { createRequire } from "node:module";

/** A node of the tree oxc parses, with its place in the text. */
export interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

type Parse = (file: string, text: string) => { program: Node; errors: unknown[] };
let parseSync: Parse | undefined;

/** The program in `text`, or `undefined` where it doesn't parse. */
export function parsed(text: string): Node | undefined {
  parseSync ??= (createRequire(import.meta.url)("vite-plus") as { parseSync: Parse }).parseSync;
  const { program, errors } = parseSync("config.ts", text);
  return errors.length ? undefined : program;
}

export const nodes = (value: unknown): Node[] => (Array.isArray(value) ? (value as Node[]) : []);

/** The object a config exports, as in `export default defineConfig({…})` or `{…}`. */
export function exported(text: string): Node | undefined {
  const body = nodes(parsed(text)?.["body"]);
  let value = body.find((node) => node.type === "ExportDefaultDeclaration")?.["declaration"] as
    | Node
    | undefined;
  if (value?.type === "CallExpression") value = nodes(value["arguments"])[0];
  return value?.type === "ObjectExpression" ? value : undefined;
}

export const keyOf = (property: Node): unknown => {
  const key = property["key"] as Node;
  if (property["computed"]) return undefined;
  const name: unknown = key["name"] ?? key["value"];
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
    node = properties(node).find((it) => keyOf(it) === key)?.["value"] as Node | undefined;
  }
  return node;
}

/** A node's value, where it's a literal, an array or an object of them, and `undefined` where
 *  it isn't. Inside an array or an object, a value that isn't read is left out. */
export function literal(node: Node | undefined): unknown {
  if (!node) return undefined;
  switch (node.type) {
    case "Literal": {
      const regex = node["regex"] as { pattern: string; flags: string } | undefined;
      return regex ? new RegExp(regex.pattern, regex.flags) : node["value"];
    }
    case "ArrayExpression":
      return nodes(node["elements"])
        .map(literal)
        .filter((it) => it !== undefined);
    case "ObjectExpression":
      return Object.fromEntries(
        properties(node)
          .map((it) => [keyOf(it), literal(it["value"] as Node)])
          .filter(([, value]) => value !== undefined),
      );
    default:
      return undefined;
  }
}

/** Every node under `node`, itself first, in the order they're written. */
export function within(node: Node): Node[] {
  const children = Object.values(node).flatMap((value) =>
    (Array.isArray(value) ? value : [value]).filter(
      (it): it is Node => typeof (it as Node | null)?.type === "string",
    ),
  );
  return [node, ...children.flatMap(within)];
}

/** The object a config passes to a call of `name`, like `sveltekit({…})`, wherever it's made. */
export function passedTo(text: string, name: string): Node | undefined {
  const program = parsed(text);
  const call = (program ? within(program) : []).find(
    (node) => node.type === "CallExpression" && (node["callee"] as Node)["name"] === name,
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
 * Anything else, like an import, a call or a spread of the config, reads as `undefined`. The
 * caller then loads the config to know.
 */
type Consts = Map<string, Node>;

// The `const`s the program declares at its top, exported or not, by name.
function constsOf(program: Node): Consts {
  const consts: Consts = new Map();
  for (const statement of nodes(program["body"])) {
    const declared = (statement["declaration"] as Node | undefined) ?? statement;
    if (declared.type !== "VariableDeclaration" || declared["kind"] !== "const") continue;
    for (const it of nodes(declared["declarations"])) {
      const id = it["id"] as Node;
      if (id.type === "Identifier" && it["init"])
        consts.set(String(id["name"]), it["init"] as Node);
    }
  }
  return consts;
}

// Whether `name` is read as an object anywhere, as in `name.push(…)` or `name[0] = …`.
const changeable = (program: Node, name: string): boolean =>
  within(program).some(
    (node) => node.type === "MemberExpression" && (node["object"] as Node)["name"] === name,
  );

// The strings a list node holds, or `undefined` where the file alone can't say.
function strings(
  node: Node | undefined,
  program: Node,
  consts: Consts,
  seen: string[],
): string[] | undefined {
  if (node?.type === "TSAsExpression" || node?.type === "TSSatisfiesExpression")
    return strings(node["expression"] as Node, program, consts, seen);
  if (node?.type === "Identifier") {
    const name = String(node["name"]);
    const init = consts.get(name);
    if (!init || seen.includes(name) || changeable(program, name)) return undefined;
    return strings(init, program, consts, [...seen, name]);
  }
  if (node?.type !== "ArrayExpression") return undefined;
  const out: string[] = [];
  for (const element of node["elements"] as (Node | null)[]) {
    const value = element?.type === "Literal" ? element["value"] : undefined;
    const got =
      element?.type === "SpreadElement"
        ? strings(element["argument"] as Node, program, consts, seen)
        : typeof value === "string"
          ? [value]
          : undefined;
    if (!got) return undefined;
    out.push(...got);
  }
  return out;
}

// Whether an object node is written whole, with no spread and no computed key.
const whole = (object: Node | undefined): boolean =>
  object?.type === "ObjectExpression" &&
  nodes(object["properties"]).every((it) => it.type === "Property" && keyOf(it) !== undefined);

/** The strings in the list at `path` of the object a config exports, `[]` where the config
 *  writes none, and `undefined` where only loading the config can say. */
export function writtenStrings(text: string, path: string[]): string[] | undefined {
  const program = parsed(text);
  let node = exported(text);
  if (!program) return undefined;
  for (const key of path) {
    if (!whole(node)) return undefined;
    const next = at(node, [key]);
    if (!next) return [];
    node = next;
  }
  return strings(node, program, constsOf(program), []);
}
