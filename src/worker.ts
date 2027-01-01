/** @prose
 * # A repository's Worker
 *
 * What a repository deploys, read from its Worker config. The survey, the rules and the command
 * all read it here.
 *
 * A repository deploys if it has a `cloudflare.config.ts`, and the Worker's name is read from it,
 * with its first domain, whether it turns off `workers.dev` and preview URLs, and what it deploys.
 * The addresses are on unless the config says otherwise. A wrangler config is no Worker, since
 * craftz deploys only with cf, and [`cloudflare-config`](rules/cloudflare.ts) names it.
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
 * a static site that still loads it is what `cloudflare-static` takes out.
 *
 * `cloudflare.config.ts` is parsed, as [config.ts](config.ts) reads every config, so a key is
 * found by where it sits. A config that still calls `site()` reads the same, since its one
 * argument is the Worker.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exported, literal } from "./config.ts";
import { steps } from "./reference.ts";
import { isRecord, valueIn } from "./shape.ts";

/** A repository's Worker, as its config states it. */
export type Worker = {
  file: string;
  name: string;
  domain: string | undefined;
  workersDev: boolean;
  previewUrls: boolean;
  /** The folder `ship` uploads, or the one a config not yet moved names. */
  directory: string | undefined;
  /** Where the config still names the folder, as cf's config no longer does. */
  namesFolder: boolean;
  deploys: "static" | "app";
};

/** The Worker's config, as cf writes it. */
export const CONFIG = "cloudflare.config.ts";

/** wrangler's configs, which craftz no longer deploys, so `cloudflare-config` names each. */
export const WRANGLER = ["wrangler.jsonc", "wrangler.toml"];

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

const string = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** cf's `worker`, or a `site()` call's argument, which is the Worker itself. */
function cf(text: string): Record<string, unknown> | undefined {
  const value = literal(exported(text));
  if (!isRecord(value)) return undefined;
  return isRecord(value["worker"]) ? value["worker"] : value;
}

/** The Worker the config files state, by name, or none. */
export function worker(files: Record<string, string | undefined>): Worker | undefined {
  const text = files[CONFIG];
  const config = text ? cf(text) : undefined;
  const name = string(config?.["name"]);
  if (!config || !name) return undefined;
  const named = string(valueIn(config["assets"], "directory"));
  const { domains } = config;
  const pkg = JSON.parse(files["package.json"] || "{}") as {
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const builds = !!(pkg.dependencies?.[ADAPTER] ?? pkg.devDependencies?.[ADAPTER]);
  return {
    file: CONFIG,
    name,
    domain: Array.isArray(domains) ? string(domains[0]) : undefined,
    workersDev: config["workersDev"] !== false,
    previewUrls: config["previewUrls"] !== false,
    directory: shipped(pkg.scripts?.["ship"]) ?? named,
    namesFolder: named !== undefined,
    deploys: !config["entrypoint"] && !builds ? "static" : "app",
  };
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
  return worker({ [CONFIG]: text(CONFIG), "package.json": text("package.json") });
}
