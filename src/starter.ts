/** @prose
 * # What a new repository starts with
 *
 * The files `craftz new` writes, before the rules' fixes write the rest. It writes only what's the
 * new repository's own: its name and description, its source, the Vite config for what it
 * publishes and deploys.
 *
 * Then it runs every fix in [rules.ts](rules.ts), the same ones `craftz fix` runs. They write the
 * rest: the versions and engines, the shared scripts, CI, the editor settings, pnpm's settings, the
 * shared sections of `AGENTS.md`, a package's release files, and a first version of each doc. So it
 * can't follow the rules any less than `craftz fix` does, and a rule's fix reaches the next
 * repository with no second copy here. What it does write is built from
 * [the reference](../reference/README.md) where it can be, like `.gitignore`, which the reference
 * holds as `gitignore`. The licence is craftz's own. `tsconfig.json` starts as its `include`, and
 * the config without `fmt`, `lint`, a package's publint, types and platform or a site's browsers,
 * since their rules' fixes write the rest. `pnpm test` checks the result against the survey.
 *
 * It formats with oxfmt's own `format`, with the options [ruled.ts](ruled.ts) states, so nothing
 * about the format is copied here.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Shape, fixFiles, listed, shipping } from "./rules.ts";
import { CRAFTZ, OWNER, VERSIONS, here, root } from "./reference.ts";
import { runBlock } from "./edit.ts";
import { type Config, RULED, written } from "./ruled.ts";
import { DEPARTURES, departuresText } from "./departures.ts";
import { NONE } from "./record.ts";
import { type FormatConfig, format } from "vite-plus/fmt";

/** What `new` starts: the axes it reads, with the repository's visibility and the site's audience. */
export type Start = Shape & { private: boolean; internal: boolean };

/** A new repository: its name, what it is in a sentence, and what it starts as. */
export type NewRepo = { name: string; description: string; start: Start };

// A file of the reference, and one of craftz's own for what the reference doesn't hold.
const read = (file: string): string => readFileSync(join(here, file), "utf8");
const own = (file: string): string => readFileSync(join(root, file), "utf8");

type Pkg = {
  scripts: Record<string, string>;
  devDependencies: Record<string, string>;
};
const reference = JSON.parse(read("package.json")) as Pkg;

const npm = (tool: string): string => {
  const version = VERSIONS[tool];
  if (!version) throw new Error(`the reference names no version for ${tool}`);
  return version;
};
const ours = (...tools: string[]) =>
  Object.fromEntries(tools.map((tool) => [tool, reference.devDependencies[tool]]));
const scripts = (...names: string[]) =>
  Object.fromEntries(names.map((script) => [script, reference.scripts[script]]));
const devDependencies = (): Record<string, string | undefined> => ({
  "@amitkaps/craftz": npm(CRAFTZ),
  "@amitkaps/prose": npm("@amitkaps/prose"),
  ...ours("@types/node", "vite-plus"),
});

// A repository that isn't a package. The reference's site script builds its prose site, which a
// new site doesn't have. Vite builds it into `dist`, which `ship` uploads, where the reference's
// uploads `.prose`.
function unpublished({ name, description, start }: NewRepo): object {
  const built = start.site
    ? {
        ...scripts("dev", "build", "preview", "check", "test", "verify"),
        ship: "craftz deploy dist",
      }
    : scripts("check", "test", "verify");
  return {
    name,
    private: true,
    description,
    type: "module",
    scripts: built,
    devDependencies: devDependencies(),
  };
}

// A package. Its build is `vp pack`, so its site is the one `prose build` writes, as markz's is.
function published({ name, description, start }: NewRepo): object {
  return {
    name: `@${OWNER}/${name}`,
    version: "0.0.0",
    description,
    ...(start.site ? { homepage: `https://${name}.amitkaps.com` } : {}),
    license: "MIT",
    repository: { type: "git", url: `git+https://github.com/${OWNER}/${name}.git` },
    type: "module",
    exports: {
      ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
      "./package.json": "./package.json",
    },
    scripts: {
      dev: "vp pack --watch",
      build: "vp pack",
      ...scripts("check", "test", "verify"),
      ...(start.site ? scripts("site", "ship") : {}),
    },
    devDependencies: devDependencies(),
  };
}

const packageJson = (repo: NewRepo): string =>
  JSON.stringify(repo.start.package ? published(repo) : unpublished(repo), null, 2);

function tsconfig(shape: Shape): string {
  const include = [
    "src",
    "tests",
    "vite.config.ts",
    ...(shape.site ? ["cloudflare.config.ts"] : []),
  ];
  return JSON.stringify({ include }, null, 2);
}

// Text as the lines of an `@prose` comment, each within 100 characters.
function wrapped(text: string): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length < 97)
      lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

// The scripts `verify` runs side by side: a tool has nothing to build, and a package's site is
// the one `prose build` writes.
const verified = (shape: Shape): string[] => [
  "check",
  "test",
  ...(shape.package || shape.site ? ["build"] : []),
  ...(shape.package && shape.site ? ["site"] : []),
];

function viteConfig(shape: Shape): string {
  const what = listed([
    ...(shape.package ? ["packs the package"] : []),
    ...(shape.site && !shape.package ? ["builds the site"] : []),
    "checks it",
  ]);
  // The summary stays short, and how each part builds goes below it, since a summary holds 60
  // words at most.
  const summary = [
    `One Vite+ config ${what}.`,
    "The format and lint are the ones the rules ask every config to write out.",
  ];
  const detail = [
    ...(shape.package
      ? [
          "`vp pack` writes ESM for Node, with its types from Oxc, and runs publint, which fails the build on a package npm would serve badly.",
        ]
      : []),
    ...(shape.site
      ? [
          shape.package
            ? "The site is the repository read as prose, the folder `prose build` writes, so Vite doesn't build it. `pnpm ship` uploads it, as `craftz deploy .prose`, to the Worker [cloudflare.config.ts](cloudflare.config.ts) states."
            : "Vite builds the site from `index.html` into `dist`, and `pnpm ship` uploads it, as `craftz deploy dist`, to the Worker [cloudflare.config.ts](cloudflare.config.ts) states.",
        ]
      : []),
    ...(shape.package || shape.site
      ? []
      : ["There's nothing to build or serve, so Vite+ is here for its checks and tests."]),
  ];
  const pack = `  pack: {
    entry: ["src/index.ts"],
    format: ["esm"],
    clean: true,
    fixedExtension: false,
  },
`;
  return `/** @prose
 * # ${shape.package || shape.site ? "The build" : "The checks"}
 *
 * ${[summary, detail].map((paragraph) => wrapped(paragraph.join(" ")).join("\n * ")).join("\n *\n * ")}
 */
import { defineConfig } from "vite-plus";

export default defineConfig({
${[...(shape.package ? [pack] : []), runBlock(verified(shape))].join("\n")}
  test: {
    expect: { requireAssertions: true },
    include: ["tests/**/*.test.ts"],
    exclude: ${written((RULED["test"] as Config)["exclude"])},
  },
});
`;
}

function agents(name: string, description: string): string {
  // A description in the packages' style, like "markz — small, opinionated Markdown.", names it.
  const intro = description.startsWith(name) ? description : `${name}: ${description}`;
  return `# AGENTS.md

${intro}

## This repository

- Nothing yet beyond the rules. What's particular to ${name} goes here.
`;
}

function readme(name: string, shape: Shape, description: string): string {
  const install = shape.package
    ? `\n## Install\n\n\`\`\`sh\npnpm add @${OWNER}/${name}\n\`\`\`\n\nIt needs the Node that \`engines\` in its \`package.json\` names, the Node it's built and tested on.\n`
    : "";
  return `# ${name}

${description}
${install}
Read [the docs](docs/README.md) for its design, plan and lessons. It follows [craftz's rules](https://craftz.amitkaps.com/docs/rules.md) for how it ${listed(
    [
      ...(shape.package || shape.site ? ["builds", "checks"] : ["checks"]),
      ...shipping(shape, "releases", "deploys"),
    ],
  )}.
`;
}

function cloudflareConfig(name: string, internal: boolean): string {
  const why = internal
    ? `
 *
 * It's internal, so a Cloudflare Access application covers its domain, with a policy that lets
 * in only who it's for.`
    : "";
  return `/** @prose
 * # The Worker
 *
 * What Cloudflare runs: its name, domain and compatibility date, and \`workers.dev\` and
 * preview URLs off, so the site answers only on its domain. The \`ship\` script names the folder
 * it serves.
 *
 * Keep the name equal to the Worker connected to this repository in the dashboard. The build and
 * deploy commands are set on the Worker, as craftz's rules list.${why}
 */
export default {
  worker: {
    name: "${name}",
    domains: ["${name}.amitkaps.com"],
  },
};
`;
}

const page = (name: string, description: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <meta name="description" content="${description}" />
  </head>
  <body>
    <h1>${name}</h1>
    <p>${description}</p>
  </body>
</html>
`;

const entry = (name: string, description: string): string => `/** @prose
 * # ${name}
 *
 * ${description}
 */

/** Says hello, as a start to replace. */
export function hello(who: string): string {
  return \`Hello, \${who}.\`;
}
`;

const test = `/** @prose
 * # The first test
 *
 * What the starting function returns, as a test to replace.
 */
import { expect, test } from "vite-plus/test";
import { hello } from "../src/index.ts";

test("says hello", () => {
  expect(hello("world")).toBe("Hello, world.");
});
`;

// The files `new` writes itself, by path.
function starting({ name, description, start }: NewRepo): Record<string, string> {
  return {
    "package.json": `${packageJson({ name, description, start })}\n`,
    "tsconfig.json": `${tsconfig(start)}\n`,
    // Its first code is the few files written here, which are past no code-health target.
    [DEPARTURES]: departuresText({ codeHealth: NONE }),
    "vite.config.ts": viteConfig(start),
    "AGENTS.md": agents(name, description),
    "README.md": readme(name, start, description),
    // npm leaves a `.gitignore` out of a package, so the reference holds it without the dot.
    ".gitignore": read("gitignore"),
    // A private repository isn't shared, so it has no licence to share it under.
    ...(start.private ? {} : { LICENSE: own("LICENSE") }),
    "src/index.ts": entry(name, description),
    "tests/index.test.ts": test,
    "src/README.md": "# Source\n\nThe code, with [index.ts](index.ts) as its entry.\n",
    "tests/README.md": "# Tests\n\nThe tests, one file for each part of [the source](../src/).\n",
    ...(start.site ? { "cloudflare.config.ts": cloudflareConfig(name, start.internal) } : {}),
    ...(start.site && !start.package ? { "index.html": page(name, description) } : {}),
  };
}

/** Writes a new repository's files into `dir`, which must not exist. */
export async function write(dir: string, repo: NewRepo): Promise<void> {
  if (existsSync(dir)) throw new Error(`${dir} already exists`);
  for (const [file, text] of Object.entries(starting(repo))) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  fixFiles(dir, here);
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  // Formatted as `vp fmt` formats it, with the rules' options, so the repository starts out formatted.
  const fmt = RULED["fmt"] as FormatConfig;
  const formatted = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(json|ts|md|ya?ml|html)$/.test(file))
    .map(async (file) => {
      const path = join(dir, file);
      const text = readFileSync(path, "utf8");
      const { code, errors } = await format(file, text, fmt);
      if (errors.length) throw new Error(`${file} doesn't format: ${errors[0]?.message}`);
      if (code !== text) writeFileSync(path, code);
    });
  await Promise.all(formatted);
}
