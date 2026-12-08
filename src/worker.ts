/** @prose
 * # A repository's Worker
 *
 * What a repository deploys, read from its Worker config. The survey, the rules and the command
 * all read it here.
 *
 * A repository deploys if it has a Cloudflare config, and the Worker's name is read from it.
 * `cloudflare.config.ts` is the one to use, and `wrangler.jsonc` and `wrangler.toml` are the ones
 * still on wrangler. Each is read for its name, its first domain, whether it turns off
 * `workers.dev` and preview URLs, and what it deploys. The addresses are on unless the config says
 * otherwise.
 *
 * The folder a static site serves is the one its `ship` script hands `craftz deploy`, as cf's
 * `cf deploy ./dist` takes it, since cf's config leaves the files to the build. A config that
 * still names it as `assets.directory` is read too, so the fix can move it
 * ([the Cloudflare rules](rules/cloudflare.ts)).
 *
 * What it deploys is the deploy axis in [the rules](../docs/design.md#axes). A static site is a
 * `cloudflare.config.ts` with no `entrypoint`, in a repository that installs nothing that builds a
 * Worker, since its files are what craftz uploads. Every other Worker is an app. SvelteKit's
 * Cloudflare adapter builds one from a config with no `entrypoint`, since it supplies it, so a
 * repository with the adapter is an app. Cloudflare's Vite plugin alone isn't read as one, since
 * a static site that still loads it is what `cloudflare-static` takes out. A wrangler config is
 * an app even with no `main`, since the adapter can set it.
 *
 * `cloudflare.config.ts` and `wrangler.jsonc` are parsed, as [config.ts](config.ts) reads every
 * config, so a key is found by where it sits. A config that still calls `site()` reads the same,
 * since its one argument is the Worker. Only an app's `wrangler.toml` is read with regular
 * expressions, since nothing installed parses TOML, and it goes when the app moves to cf.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exported, jsonc, literal } from "./config.ts";
import { steps } from "./reference.ts";

/** A repository's Worker, as its config states it. */
export type Worker = {
  file: string;
  name: string;
  domain?: string;
  workersDev: boolean;
  previewUrls: boolean;
  /** The folder `ship` uploads, or the one a config not yet moved names. */
  directory?: string;
  /** Where the config still names the folder, as cf's config no longer does. */
  namesFolder: boolean;
  deploys: "static" | "app";
};

/** The Worker configs, cf's first, then wrangler's. */
export const CONFIGS = ["cloudflare.config.ts", "wrangler.jsonc", "wrangler.toml"];

// What builds a Worker from a config with no `entrypoint`, so a repository with it is an app.
const ADAPTER = "@sveltejs/adapter-cloudflare";

// What runs craftz's deploy, in a repository and in craftz itself.
const DEPLOYS = [
  ["craftz", "deploy"],
  ["node", "src/cli.ts", "deploy"],
];

/** The folder a `ship` script hands `craftz deploy`, the word after it, or none. */
export function shipped(ship: string | undefined): string | undefined {
  for (const step of steps(ship ?? "")) {
    const words = step.split(/\s+/);
    const deploy = DEPLOYS.find((it) => it.every((word, i) => words[i] === word));
    if (deploy && words.length === deploy.length + 1) return words[deploy.length];
  }
  return undefined;
}

type Config = Record<string, unknown> & { assets?: { directory?: unknown } };

const string = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** cf's `worker`, or a `site()` call's argument, which is the Worker itself. */
function cf(text: string): Config | undefined {
  const value = literal(exported(text)) as Config | undefined;
  return (value?.["worker"] as Config | undefined) ?? value;
}

/** wrangler's TOML, read for the keys it states once each. */
function toml(text: string): Config {
  const value = (key: string): string | undefined =>
    new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, "m").exec(text)?.[1];
  const off = (key: string): false | undefined =>
    new RegExp(`^${key}\\s*=\\s*false`, "m").test(text) ? false : undefined;
  const pattern = /pattern\s*=\s*"([^"]+)"/.exec(text)?.[1];
  return {
    name: value("name"),
    routes: pattern ? [{ pattern }] : [],
    workers_dev: off("workers_dev"),
    preview_urls: off("preview_urls"),
    assets: { directory: value("directory") },
  };
}

const READ: Record<string, (text: string) => Config | undefined> = {
  "cloudflare.config.ts": cf,
  "wrangler.jsonc": (text) => jsonc(text) as Config | undefined,
  "wrangler.toml": toml,
};

/** The Worker the config files state, by name, or none. */
export function worker(files: Record<string, string | undefined>): Worker | undefined {
  for (const file of CONFIGS) {
    const text = files[file];
    const config = text ? READ[file]!(text) : undefined;
    const name = string(config?.["name"]);
    if (!config || !name) continue;
    const routes = (config["routes"] ?? []) as { pattern?: unknown }[];
    const named = string(config.assets?.directory);
    const pkg = JSON.parse(files["package.json"] || "{}") as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const builds = !!(pkg.dependencies?.[ADAPTER] ?? pkg.devDependencies?.[ADAPTER]);
    return {
      file,
      name,
      domain: string((config["domains"] as unknown[] | undefined)?.[0] ?? routes[0]?.pattern),
      workersDev: (config["workersDev"] ?? config["workers_dev"]) !== false,
      previewUrls: (config["previewUrls"] ?? config["preview_urls"]) !== false,
      directory: shipped(pkg.scripts?.["ship"]) ?? named,
      namesFolder: file === "cloudflare.config.ts" && named !== undefined,
      deploys:
        file === "cloudflare.config.ts" && !config["entrypoint"] && !builds ? "static" : "app",
    };
  }
  return undefined;
}

/** The Worker a folder's config states, read from disk. */
export function workerIn(dir: string): Worker | undefined {
  const text = (file: string): string => {
    try {
      return readFileSync(join(dir, file), "utf8");
    } catch {
      return "";
    }
  };
  return worker(Object.fromEntries([...CONFIGS, "package.json"].map((file) => [file, text(file)])));
}
