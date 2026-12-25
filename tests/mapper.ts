/** @prose
 * # A project with a content mapper
 *
 * A SvelteKit repository's `tsconfig.json` registers a content mapper, and `vp check` runs it only
 * when `TSRS_LINT_RUN_EXTERNAL_CODE` allows it. This project stands in for one. Its mapper only
 * leaves a file, so a test sees whether the mapper's process ran.
 *
 * The mapper is installed, since tsrs resolves a mapper before it asks whether it may run one. A
 * mapper that isn't installed fails the same way with the variable or without it.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmp } from "./temp.ts";

/** A project whose tsconfig registers a mapper that leaves a file, with `a.ts` holding `code`. */
export function mapperProject(code = "export const a = 1;\n"): { dir: string; ran: () => boolean } {
  const dir = tmp("craftz-mapper-");
  const mapper = join(dir, "node_modules", "marker-mapper");
  mkdirSync(mapper, { recursive: true });
  const contentMapper = { exec: ["node", "server.js"], extensions: [".svelte"] };
  writeFileSync(
    join(mapper, "package.json"),
    JSON.stringify({ name: "marker-mapper", type: "module", typescript: { contentMapper } }),
  );
  const marker = join(dir, "ran");
  writeFileSync(
    join(mapper, "server.js"),
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "");\n`,
  );
  writeFileSync(join(dir, "package.json"), '{ "type": "module" }');
  writeFileSync(join(dir, "a.ts"), code);
  writeFileSync(join(dir, "b.svelte"), '<script lang="ts">const b = 1;</script>\n');
  writeFileSync(
    join(dir, "vite.config.ts"),
    'export default { lint: { options: { typeAware: true, typeCheck: true }, rules: { "no-debugger": "error" } } };\n',
  );
  const contentMappers = [{ package: "marker-mapper", include: ["*"], extensions: [".svelte"] }];
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { types: [] },
      contentMappers,
      include: ["a.ts", "b.svelte"],
    }),
  );
  return { dir, ran: () => existsSync(marker) };
}
