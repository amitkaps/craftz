# Rules

How every repository builds, checks, deploys and releases, and the practice its code follows. Each rule is an instruction with its reason. `craftz check` names each rule a repository has drifted from by its id, and `craftz rules <id>` prints that rule.

- **Yours.** Your code, your own libraries, and your own scripts, lint rules, workflows and docs. A part's **Yours.** line says what's yours in it.
- **The shared core.** Whatever a rule names, like the shared tools' versions and settings, the same in every repository. A rule changes in craftz, never in one repository, so every repository moves together. `craftz fix` writes what can be automated.
- **When a tool blocks a rule,** hold it in `craftz.config.ts` with the reason, as [Holds](#holds) says.

**The reference** is craftz's copy of each shared file, in `node_modules/@amitkaps/craftz/reference/` and [on the site](../reference/README.md). A rule that says "the reference's" means the value there, which `craftz check` reads.

## Practice

How a repository's code is written, from what its lessons taught. Each principle here was learned in more than one repository before it was written down. There are eleven, for three moments of a change: before the code, while writing it, and after it runs.

A repository's `lessons.md` groups each lesson under the principle it shows, and links it here, so the next lesson of the same kind shows the principle needs a check. A principle with a check has an id under it, and the rest are for an agent to read before writing code.

### Before

What's right, where it stops, and where the cost is now, each settled before the code that changes it.

#### Write the spec first

Code written before what it should do was judged by what it happened to do. So what's right is written first, as a grammar, a rule, a command in usage or a test that fails. The code then meets it, and a test holds the two together. The spec can be wrong too. A disagreement is settled by naming the rule that decides it, and fixing whichever side is wrong, never by loosening the check.

#### Draw the boundaries first

What a thing wasn't going to do was decided late, by whatever got built first. So before the code, write down where it stops. That's what's out of scope, and the limit on each cost a reader or a run pays, like a package's size or `verify`'s time. A ruled-out idea is written down with its reason, so it isn't built again. A limit is measured in every pull request, and over it, the code gets smaller, or the lessons say why it stays over.

#### Measure before changing

A guess at what's slow, big or needed was wrong more often than not. So time each part before changing one, and change the part the measure points to. Timing needs a warm engine, the best of several runs and inputs big enough to measure, since one run on a busy machine can differ by a third.

### During

How the code is written, so it stays one thing and does only what's needed.

#### Don't repeat yourself

A rule, a value, a piece of work or a step written in two places drifted in one, or got skipped in one. So write each once, in docs, in code and in what's run, and point the rest at it. In code, share it when the second copy appears, not before. A step a doc asks for, or a script an agent writes again, becomes a command, run inside the one already run at that moment, like `pr` running `verify`. Where it can, a test holds the one place to its users by id. craftz is this principle across repositories.

#### One name, one meaning

A name, a flag or a type that meant two things broke on the case where they differed, and two names for one thing read as two things. So each concept has one name, in code and in docs alike, and each name means one concept. Name a thing for what it does, not where it began, so an error, a warning code or a flag reads right without its docs. When a name starts to mean a second thing, split it, rather than teaching its readers the cases.

#### Make wrong code fail to compile

A value that two functions could make drifted, and a rule naming its one maker caught the copy only after it was written. So where a value has one maker, give it a type only that maker returns, like a `Time` that only `toTime` makes, and give a fixed set of kinds a union. Parse data where it comes in, from storage, a URL or an upload, into that type, and trust the type after. The maker holds the only `as` cast, and `typescript/no-unsafe-type-assertion` in a repository's own `lint.rules` finds the rest. Before branding a value, pass the whole thing rather than one of its fields.

#### Parse, don't match text

A regular expression over a config, a doc or code read keys from comments and missed what was laid out another way. So a file is read with the parser for its language, like oxc for code and config, and markz for Markdown, and a value is found by where it sits. Read only what's written as a literal, and treat the rest as unknown. A tool that says a number only in a sentence, like oxlint's `File has too many lines (420).`, is read with that sentence's grammar, as [messages.ts](../src/messages.ts) does. A test holds the grammar to the tool that's installed, so a patch that rewords the sentence fails it.

#### Build only what gets used

The first views, plugins and channels were most of the work, and few were opened. So build the smallest thing that gets read, and watch whether it is. Weigh a tool by what a repository runs of it, not by what it's for. Improve what every agent already reads, `AGENTS.md`, before adding a channel.

### After

How a change shows it worked, before it lands.

#### Try it on the real thing

A check, a fix or a design that passed on examples failed on a real repository, a real page or the package as it ships. So run a change where it will run before it lands. That means a fix on each repository's files, a command from the packed tarball, a build on the largest site at hand, and a claim about another tool through that tool. Read what it's judged on from the source, at that moment, like `main` on GitHub or a tool's installed types, never a clone or a summary. Choose a new test input for what it reaches that the others don't, not for being one more of the same kind.

#### Have a way to verify

A change that only a person could check was made slowly, and broke what nobody looked at. A change a machine can check is cheap to make, and to make again. So each thing that matters has a check that runs on every change. That's a test against the spec, a limit, or a second implementation run on the same input, like micromark for markz or shiki for prose. A rewrite is checked against what it replaces, with each difference that's meant listed and every other one a bug. Where nothing can check it yet, build the check before the change.

#### Silence is the failure

A warning nobody has to read is never read, and a catch that takes every error hides the one that mattered. So a check fails where it can't be sure, and a tool warns only where a rewrite would help. A run says everything it found and what it didn't check. A check that can't fail isn't a check, so fix it or remove it. Catch only the error you expect, beside the call that throws it. A test that fails and then passes on a re-run is a bug, so its cause is fixed. A re-run or a retry that turns it green hides the error that mattered.

## Tools

Every repository runs one toolchain, Vite+ on pnpm and Node, at the same versions, so a fix made in one works in all.

### Vite+

One `vite.config.ts`, run through `vp`, covers dev, build, format, lint, test and a package's `vp pack`. `defineConfig` comes from `vite-plus`. The `fmt` and `lint` blocks are written out in each config, so a repository's format and lint show in its own files.

- [`tools-fmt`]{#tools-fmt}: `fmt` is oxfmt's defaults with `proseWrap: "never"`, so a changed Markdown paragraph shows as one line in a diff. Wrap `@prose` comments by hand at 100 characters, since no oxfmt setting wraps them.
- [`tools-lint`]{#tools-lint}: `lint` is type-aware and type-checks, with `typescript`, `unicorn` and `import` among its `plugins`, so `check` covers types with no `tsc`. Its `rules` add 29 to oxlint's correctness category, listed in [ruled.ts](../src/ruled.ts). Most are type-aware, like `no-floating-promises` and `no-unsafe-member-access`, and a trial across the repositories found them worth their cost. `no-empty` fails an empty block, so an empty `catch` says why in a comment inside it. The fix adds a missing plugin or rule.
- [`tools-code-health`]{#tools-code-health}: `codeHealth` in `craftz.config.ts` records how easy the code is to read and change, apart from package size and speed. Each measure has its target and how many places are `over` it and over each doubling of it, like `functionLoc: { target: 50, over: { 50: 15, 100: 2 } }`. A band it doesn't list has none. The measures are `complexity` over 20, a `depth` of nesting over 4 and `params` over 4. Lines of code skip blanks and comments, and count over 50 in a function, as `functionLoc`, and over 300 in a source file, as `fileLoc`. A test file is one under `tests/` or `test/`, or named like `*.test.ts` or `*.spec.ts`, and `functionLoc`, `fileLoc` and `fileImports` leave it out. A `describe` is one function round a list of tests, so its length says little about them. `fileImports` counts a source file that imports over 10 modules, as oxlint's `import/max-dependencies` counts them. A module imported twice counts once, a type's import counts, and a re-export or a dynamic import doesn't. Ten is about the 90th percentile in four repositories, so it finds a file that reaches unusually far. `cycleImports` counts each import that closes a cycle between files, as oxlint's `import/no-cycle` finds it, with no size, so its target is 0 and it has one band. An import of types alone counts too, though none ships, since it binds the reader to the module that makes the type. Oxlint leaves those out unless told. Each count can only go down, and one recorded against an old target, or as a single count from before the bands, is counted again. `check` fails a count above the record and names every place, so a change that adds one finds it, and so does a place that grows into the next band. A ceiling at today's worst would guard only the worst place, and the rest could grow up to it. It also fails a count below the record, and the fix writes the lower count, which `pnpm pr` does before `verify`. It measures a repository's own code, leaving out what `lint.ignorePatterns` does as `vp lint` reads `vite.config.ts`, with its mode. So a list written as a variable counts, and a config that can't load fails. A lint rule at the target would fail every place past it today, and disabling each would hide it. Oxlint runs once, at each target, and each place's size is read from its message with a grammar written for it. So a message the grammar doesn't read fails the check, naming oxlint's version, rather than skip a place. The measure takes 2 seconds at most on the largest repository, since every `verify` runs it. A private application of 1,750 files takes 1.3 seconds, most of it oxlint finding the file each import names, which both import measures share. A measure that would pass the limit earns its time first. The measures are [health.ts](../src/health.ts)'s.
- [`tools-craftz-config`]{#tools-craftz-config}: a repository's holds and its code-health record are in `craftz.config.ts`, and `package.json` has no `craftz` key. A change to `package.json` reads as a dependency or a release to the tools that watch it, so lowering the record there reran every test. The fix moves the key there. The file holds only literals, since `check` parses it and never runs it.
- [`tools-test`]{#tools-test}: `test.exclude` lists `**/node_modules/**`, `**/.git/**` and `.claude/worktrees/**`, since naming `exclude` replaces Vitest's two. An agent works in a worktree under `.claude/worktrees/`, with a copy of the tests, and an include like `**/*.test.ts` runs them beside the repository's, so `verify` fails on another change's half-done test. The fix adds what's missing after the list's own entries.

  ```ts
  lint: {
    plugins: ["typescript", "unicorn", "import"],
    categories: { correctness: "error" },
    options: { typeAware: true, typeCheck: true },
    rules: { "no-empty": "error" },
  },
  ```

- [`tools-tsconfig`]{#tools-tsconfig}: every `tsconfig.json` writes out [the reference's](../reference/tsconfig.json) compiler options, extends nothing, and sets its own `include`. A SvelteKit one adds [what SvelteKit needs](../reference/svelte/tsconfig.json). It extends `$app/tsconfig`, whose paths and `rootDirs` SvelteKit writes, adds `$app/types` to `types`, for the types it generates, and registers the content mapper that reads a `.svelte` file. The options are strict, check JavaScript as TypeScript, and keep to `erasableSyntaxOnly`, so Node runs a `.ts` script with no build. `exactOptionalPropertyTypes` tells a key left out from one set to `undefined`, so a type that allows both says `?: T | undefined`.
- [`tools-playwright-config`]{#tools-playwright-config}: a `playwright.config.ts` sets `retries: 0`, `use: { trace: "retain-on-failure" }` and `forbidOnly: true`. A flaky test then fails and gets fixed, each failure keeps its trace, and a stray `test.only` fails on a laptop too. The fix writes each value.

**Yours.** Your own lint rules, categories, plugins and ignore patterns, beside the shared ones. Ban an import with `no-restricted-imports` and a message, rather than a test that reads source. Any rule of your own that judges one file is a lint rule, one of oxlint's or one of your `jsPlugins`. Then `vp check` runs it in the one pass that parses each file, and the editor shows it as it's written. A check across files is a script `verify` runs, never a test, and it asks the tool that already holds the view, like the type checker or the build. Run oxlint yourself only to test a rule or an override, on the test's own files, since each run starts it and parses again. A block the config works out, like `lint: shared`, is set by hand.

### The editor

- [`tools-editor`]{#tools-editor}: every repository has the reference's [.vscode/settings.json](../reference/.vscode/settings.json) and [.vscode/extensions.json](../reference/.vscode/extensions.json), and one that depends on Svelte has [svelte/](../reference/svelte/README.md)'s. They make oxc the formatter on save, through the repository's own `vp fmt` and `vp lint`, and recommend oxc's and Vitest's extensions. The fix writes both whole.

Put nothing about oxc in VS Code's user settings. A path there overrides every repository's own, and the editor then formats differently from `check`.

### Browsers

Code shipped to browsers has a floor for each engine, rather than Vite's default of 30 months for every browser.

- **Blink** (Chrome, Edge, Opera, Samsung Internet, Android's WebView): the oldest Chromium released in the last six months.
- **Gecko** (Firefox): the oldest ESR Mozilla supports.
- **WebKit** (Safari, and every browser on iOS): the newest release of the major two before the current one, where an iPhone a new iOS drops stays.

- [`tools-browsers`]{#tools-browsers}: a build that bundles code for browsers targets these floors. A site Vite bundles sets them in `build.target`. A package packs for Node, as `platform: "node"`, with no `pack.target`. One that also runs in browsers packs for `"neutral"`, with a `pack.target` of the browsers and its `engines` Node, and `/^node:/` in `pack.deps.neverBundle`. The fix writes either in.

A target rewrites syntax and adds no polyfills. So check an API newer than a floor yourself, or make sure it fails cleanly. craftz works the floors out from MDN's data, so a craftz release moves them.

### pnpm and Node

`package.json` is the one place for both versions, and the reference's has the numbers.

```json
"devEngines": {
  "packageManager": { "name": "pnpm", "version": "<pnpm>", "onFail": "download" },
  "runtime": { "name": "node", "version": ">=<node>", "onFail": "error" }
},
"engines": { "node": ">=<node>" },
"packageManager": "pnpm@<pnpm>"
```

- [`tools-pnpm`]{#tools-pnpm}: pnpm is pinned exactly, in `devEngines` with `onFail: download` and in `packageManager`, which CI reads. Any pnpm installed globally then runs the pinned one.
- [`tools-node`]{#tools-node}: `devEngines` and `engines` ask for the reference's Node, with `onFail: error`, so the wrong Node stops loudly. A package supports only that Node, so moving to the next LTS is a breaking release.

### Versions

The shared tools are at the reference's exact versions, so a craftz release is what moves them, and no two repositories differ.

- [`tools-types-node`]{#tools-types-node}: `@types/node` is the reference's, where a repository has it. It's the major of the Node `engines` allows, so code can't use newer APIs.
- [`tools-vite-plus`]{#tools-vite-plus}: `vite-plus` is the reference's, with no direct `vite`. A package that takes it as a peer asks for `^` and the reference's version, the oldest it's tested on.
- [`tools-typescript`]{#tools-typescript}: no repository depends on `typescript`, `@typescript/native` or `@typescript/native-preview`. Vite+ type-checks with `tsrs`, oxc's Rust port of TypeScript 7, so none is needed. The fix removes each.
- [`tools-svelte-check`]{#tools-svelte-check}: a SvelteKit repository has `tsrs` and `@sveltejs/ts-content-mapper` at the reference's versions. `svelte-check --tsgo` loads that `tsrs`, the build Vite+ depends on, which a test holds the reference to. The mapper `tsconfig.json` registers lets `tsrs` read a `.svelte` file, so `vp check` checks a `.ts` file's use of a component against its props. `vp check` runs a mapper only when `TSRS_LINT_RUN_EXTERNAL_CODE` allows it, which [`scripts-check`](#scripts-check) and [`scripts-fix`](#scripts-fix) set. `vite.config.ts` doesn't set it, since from Vite+ 1.11.1 the lint never sees a variable set there. The fix adds the versions, takes that line out of the config, and deletes the `tsconfig.svelte.json` craftz 0.40 wrote.
- [`tools-prose`]{#tools-prose}: `@amitkaps/prose` is an exact version, at least the reference's, where a repository has it.
- [`tools-markz`]{#tools-markz}: `@amitkaps/markz` is an exact version, at least the reference's, where a repository has it.
- [`tools-craftz`]{#tools-craftz}: `@amitkaps/craftz` is at craftz's own version, exactly, so a repository is checked against the rules it names.
- [`tools-cf`]{#tools-cf}: `cf`, Cloudflare's new command line, is the reference's, where a repository has it. craftz runs it to write the Workers' settings, and an app's `craftz deploy` runs it.
- [`tools-beta`]{#tools-beta}: keep a pre-release pinned to an exact build, since an update must not move it. Only a library a repository [ignores](#tools-ignored) may be on one, or a tool the reference pins on one, at its build. `tsrs` moves with Vite+, which may pin a pre-release of it.
- [`tools-publint`]{#tools-publint}: `publint` is the reference's, where a package has it.
- [`tools-playwright`]{#tools-playwright}: `@playwright/test` is the reference's, where a repository has it. It's the version whose Chromium the Claude Code cloud image ships, so a session screenshots with no download.

**Yours.** Your own libraries, like svelte or micromark. craftz's `align` moves them within their major, and a new major is reviewed in its own pull request.

### pnpm's settings

- [`tools-workspace`]{#tools-workspace}: `pnpm-workspace.yaml` is [the reference's](../reference/pnpm-workspace.yaml), word for word, apart from `ignoreDeps`. It keeps pnpm's one-day cooldown, which `@amitkaps/*` skips, and lets esbuild and workerd build. It points every `vite` at the build `vite-plus` depends on, since a plugin's peer on `vite` is matched by name, and pnpm would install Vite beside it. Its comments say why. The fix writes it whole.
- [`tools-ignored`]{#tools-ignored}: when a library's latest release breaks your build, pin it back to the last release that works, as an exact version. Then name it under `update.ignoreDeps` in `pnpm-workspace.yaml`, so `update`, `outdated` and `align` leave it. The comment above it says why, and when to look again.

**Yours.** The `ignoreDeps` block in `pnpm-workspace.yaml`. A shared tool is held, never ignored, since `craftz upgrade` moves it and not `pnpm update`.

**Ruled out.** A shorter cooldown, or none for the shared tools, since any number of hours is as arbitrary as pnpm's.

### Holds

When a tool keeps a repository from a rule, hold the rule in `craftz.config.ts`, with the reason and when to look again. `craftz check` then prints its drift as a warning and passes.

```ts
export default {
  hold: {
    "tools-vite-plus": "A plugin's types fail on Vite+ 1.10. Move when the plugin takes it.",
  },
};
```

Only rules a tool can block can be held. A hold on any other rule fails `craftz check`.

- **Holdable:** `tools-node`, `tools-pnpm`, `tools-types-node`, `tools-vite-plus`, `tools-typescript`, `tools-svelte-check`, `tools-prose`, `tools-markz`, `tools-cf`, `tools-publint`, `tools-playwright` and `tools-tsconfig`.

Hold for what a tool can't do, never for a preference. A hold whose rule stops drifting fails `check` until it's removed. A library no rule names is [ignored](#tools-ignored) instead.

## Scripts

Every repository uses these names, so a script means the same everywhere. Run them with `pnpm run …` in anything automated.

- [`scripts-required`]{#scripts-required}: `check`, `fix`, `verify` and `prose` are in every repository, `dev` and `build` in every site and package, and `ship` in every site. A tool's `verify` runs `check` and `test`. `test` is there when there are tests.
- [`scripts-check`]{#scripts-check}: on Vite+, `check` runs `vp check --continue-on-error`, then `pnpm prose check` and `pnpm craftz check`, and only reads. Without the flag, `vp check` stops at the first of format, lint and types that fails, so a formatting issue hid the errors behind it. A framework adds steps around `vp check`, like SvelteKit's `svelte-kit sync` before. A SvelteKit `check` runs `svelte-check --tsgo` after `vp check`, which checks `.svelte` files with `tsrs`, as [`tools-svelte-check`](#tools-svelte-check) says. Its `vp check` starts with `TSRS_LINT_RUN_EXTERNAL_CODE=1`, which lets the lint run the content mapper, since `vp check` has no setting for it yet ([voidzero-dev/vite-plus#3476](https://github.com/voidzero-dev/vite-plus/issues/3476)). Without `--tsgo`, svelte-check takes any TypeScript 5 or 6 pnpm installed for a peer, and says nothing. The fix adds the flag and the variable to a `vp check` without them, rewrites a `svelte-check` step where it stands or adds it after `vp check`, and adds a missing step at the end.
- [`scripts-fix`]{#scripts-fix}: on Vite+, `fix` is `vp check --fix`, then any of the repository's own generators, each as `pnpm run <script>`. A file a generator writes is committed, and `verify` only checks that it's current, so `pr` runs the generators before it commits, after `vp fmt`. On SvelteKit, `vp check --fix` starts with [`scripts-check`](#scripts-check)'s variable, since it lints with types too. The fix writes that step and keeps each generator after it.
- [`scripts-one-checker`]{#scripts-one-checker}: on Vite+, there are no `lint` or `fmt` scripts, and a framework adds no second formatter or linter. `check` and `fix` cover both.
- [`scripts-verify`]{#scripts-verify}: on Vite+, `verify` is exactly `vp run --no-bail --log grouped all`. `all` is a task in `vite.config.ts` that depends on `checked`, and on `tested`, `built` and `site` where there are any, and they run side by side. `checked`, `tested` and `built` are the cached tasks for `check`, `test` and `build`. What they read is the working tree, so a run with it unchanged replays them. Vite+ passes a cached task only the variables its cache names, so `checked` names `CRAFTZ_PACKED`, which a candidate run sets, even where a repository caches it its own way. A package's `site` stays uncached, since `prose build` publishes the last commit, which the cache can't see. To add a step, name its script in `all`'s `dependsOn`. A step that needs another first is a task named for its place, since a task can't share a script's name, with `dependsOn: ["built"]` or `["tested"]`. `--no-bail` runs every step to its end when one fails, so one run shows each failure, and each step that passed is cached. Without it, the first failure stopped the rest, and a second showed only once the first was fixed. The fix writes the shared tasks and their caches.
- [`scripts-prose`]{#scripts-prose}: `prose` is exactly `prose`, so `pnpm prose build` works, and `outline` is exactly `prose outline`.
- [`scripts-preview`]{#scripts-preview}: a site's `preview` is the reference's, and a SvelteKit site's starts with [`scripts-sveltekit`](#scripts-sveltekit)'s variable. A package has none.
- [`scripts-pr`]{#scripts-pr}: `pr` is `craftz pr`, with no `scripts/pr.ts`. `pnpm pr --help` says what it does.
- [`scripts-gone`]{#scripts-gone}: `gone` is `craftz gone`, with no `scripts/gone.ts`. It deletes each local branch that merged.
- [`scripts-craftz`]{#scripts-craftz}: `craftz` is exactly `craftz`, so `pnpm craftz rules` works.
- [`scripts-ship`]{#scripts-ship}: a static site's `ship` is `craftz deploy` with the folder it serves, like `craftz deploy dist`, and an app's is `craftz deploy` alone. The Worker's deploy command is `pnpm run ship`, so how a site deploys moves with craftz.
- [`scripts-sveltekit`]{#scripts-sveltekit}: a SvelteKit repository's `build` and `preview` start with `SVELTEKIT_OUT_DIR=.svelte-kit/build`, and its `test` with `SVELTEKIT_OUT_DIR=.svelte-kit/test`. Its `vite.config.ts` sets `outDir` to `process.env.SVELTEKIT_OUT_DIR ?? ".svelte-kit"`. Each then writes its own types. SvelteKit 3 still writes one `node_modules/$app/tsconfig.json` for all of them, naming the task's folder in `rootDirs`. So `sveltekit()`'s `typescript.config` sets `compilerOptions.rootDirs` to `["../..", "../../.svelte-kit/types"]`, and `prepare` runs `svelte-kit sync`. Every task then generates the file install wrote, none writes it again, and `build`, `test` and `check` run side by side. SvelteKit marks the option deprecated, so a comment above it disables `typescript/no-deprecated`. The fix prefixes the scripts, adds the sync to `prepare` and adds the option where `typescript` is unset. `outDir` is changed by hand.
- [`scripts-pnpm-names`]{#scripts-pnpm-names}: no script is named `deploy`, `publish`, `audit`, `ci`, `pipeline` or `pack`, since `pnpm <name>` runs pnpm's own command instead.

What each name does:

| Script | Does |
| --- | --- |
| `dev` | the dev server, or `vp pack --watch` for a package |
| `build` | the production build |
| `preview` | a site's: serves what `build` wrote, with `vp preview` |
| `check` | format, lint and types with `vp check`, a framework's own checker, then `prose check` and `craftz check` |
| `fix` | writes the format and lint fixes with `vp check --fix`, then the repository's generated files |
| `test` | the tests, when there are any |
| `verify` | `vp run --no-bail --log grouped all`, which runs `check`, `test`, `build` and `site` side by side |
| `ship` | uploads what `verify` built, as `craftz deploy .prose` |
| `prose` | reads the repository as a document: `prose`, so `pnpm prose build` works |
| `outline` | writes `outline.md` for agents: `prose outline` |
| `site` | a package's site, which `vp pack` doesn't build, like `prose build` or `pagez build` |
| `pr` | opens a pull request that merges itself once CI passes |
| `gone` | deletes the local branches that merged |
| `craftz` | runs craftz, so `pnpm craftz rules` works |

`verify` is what CI and Cloudflare run, so the two can't disagree, and `ship` never builds. A lifecycle script, like `prepare` or `prepack`, does only what another step needs first. A package's `prepack` is `pnpm run build`, so a tarball never ships a stale `dist/`.

**Yours.** Any other script, like a package's `size` or `fuzz` or a generator `fix` runs, and any task you add to `all`. A test that measures time is a task with `cache: false`.

### A run removes what it writes

A script removes what it wrote when it ends, like a temporary folder or a clone, and says what it kept and where. craftz's own folders are named `craftz-<what>-`, so `craftz clear` removes what a stopped run left.

## Cloudflare

A site deploys to a Cloudflare Worker with static assets, which builds and deploys each merge to `main`.

- [`cloudflare-config`]{#cloudflare-config}: a site deploys with `cloudflare.config.ts`, written as cf's config is, `export default { worker: {…} }`, with no import. It holds the Worker's name and domains. It names no folder, since cf 1.0's config leaves the files to the build. A `wrangler.toml` or `wrangler.jsonc` drifts, beside it or in its place, since craftz deploys only with cf.
- [`cloudflare-site`]{#cloudflare-site}: a static site's Worker sets the compatibility date of the reference's cf, and `workersDev` and `previewUrls` to false, so it answers only on its domain. A config that still names its folder as `assets.directory` drifts, and the fix moves it to `ship`. The fix writes what differs.
- **Deploys.** Workers Builds runs `verify` and then `ship`, with the API token the Worker's build settings name. There's no deploy step in GitHub Actions, and no secret in the repository.
- **The Worker's settings** are the same on every Worker. craftz's `align` writes them, and `craftz settings --check` reads them. Only connecting the Worker to its repository is done in Cloudflare's dashboard.

```text
Build command      pnpm run verify
Deploy command     pnpm run ship
Root directory     /
NODE_VERSION       26
Build cache        on
Previews           off
```

**Ruled out.** Previews, since CI already checks every pull request.

### A static site

A static site is one folder, built by Vite, by a plugin like Sitez or Pagez, or by `prose build`. Its `ship` names the folder, as `craftz deploy .prose`, the way `cf deploy ./dist` takes it. `craftz deploy` uploads it with Cloudflare's API, so nothing from Cloudflare is installed.

```ts
export default {
  worker: {
    name: "prose",
    domains: ["prose.amitkaps.com"],
    compatibilityDate: "2026-12-17",
    workersDev: false,
    previewUrls: false,
  },
};
```

- [`cloudflare-static`]{#cloudflare-static}: a static site depends on none of cf, `@cloudflare/vite-plugin` and wrangler, and doesn't load Cloudflare's plugin. A site with no `index.html` runs no `vp build` unless SvelteKit builds it. The fix removes them, and the ` && vp build` that ends `verify` or `build`.

A site with an `index.html` serves `dist`, and a SvelteKit app with the static adapter serves `build`. A prose site's `verify` ends with `pnpm prose build`, and anything that adds to the site runs after it.

### An app

A site that needs code on the server starts from base, the SvelteKit starter repository, with `adapter-cloudflare`. A repository with the adapter is an app, since the adapter supplies the Worker's code, so its `cloudflare.config.ts` has no `entrypoint`. The adapter writes cf's Build Output in `verify`, and `ship` is `craftz deploy`, which runs `cf deploy --prebuilt` on it. The app installs cf, since `craftz deploy` runs its own, and `svelte-kit sync` writes the Worker's types from the config.

### Internal sites

An internal site is one that Cloudflare Access covers, in a public repository or a private one. Put an Access application on its domain, in Cloudflare's Zero Trust dashboard, with a policy that lets in only who it's for. The repository's only change is a sentence in the config's `@prose` saying so. `craftz status` says whether a site is public or internal, and marks an application with no policy.

## GitHub

Every `main` takes changes the same way. Work happens in a pull request, `verify` passes on a branch up to date with `main`, and the pull request is squash-merged. [`pr`](usage.md#pr) brings a branch up to date, and [`gone`](usage.md#gone) says why one can't merge.

- [`github-rules`]{#github-rules}: `main` has one ruleset, named `main`, from [.github/ruleset.json](../reference/.github/ruleset.json). It requires a pull request with no approvals. A package's also requires the `ci` and `label` checks from GitHub Actions. Any other repository's requires no check, since its gate is [the `verify` that `pnpm pr` runs](#ci). It keeps history linear, blocks force pushes and deletion, and nobody bypasses it.
- [`github-ci`]{#github-ci}: a package's `.github/workflows/ci.yml` is [the reference's](../reference/.github/workflows/ci.yml), word for word. Any other repository has none, since its `verify` runs on the laptop. No repository has Dependabot. A step a repository adds goes in `verify`, so CI is the same everywhere. The fix writes the workflow whole, or deletes it.
- [`github-browser`]{#github-browser}: a repository with a `test:browser` script has [the reference's](../reference/.github/workflows/browser.yml) `.github/workflows/browser.yml`, word for word except its `on:` block. The fix keeps the repository's `on:`.
- **Merge settings** are from [.github/settings.json](../reference/.github/settings.json): squash only, branches deleted once merged, auto-merge on and the topic `craftz`. `craftz settings` writes them and the ruleset, and `--check` reads them.

**Yours.** A workflow of your own, like a fuzz search, and `browser.yml`'s `on:` block.

### CI

In a package, GitHub Actions runs one job, `ci`, on each pull request, and adds `label`. A repository with browser tests adds `browser`.

- **Verified on the laptop.** In a repository that isn't a package, the gate is the `verify` that `pnpm pr` runs, with `main` merged in. Once it passes, with `HEAD` and the tree as they were when it started, `pr` pushes, opens the pull request and turns on auto-merge. GitHub merges it within seconds, and `pr` waits for that and ends on `main`, pulled. `align` runs `verify` the same way before it pushes. The same holds in a Claude Code cloud session, which can push and merge but not post a commit status. A package keeps CI on GitHub Actions, since what it publishes is built from what was pushed, and its pull requests stay open until CI passes.

- **`ci`** installs with a frozen lockfile, restores Vite+'s task cache and Vitest's module cache, and runs `pnpm run verify`. It runs again on each push to `main`, so the next pull request restores `main`'s task cache, since GitHub never gives it another pull request's.
- **`label`**, in a package, checks the pull request has one [release-notes label](#release-notes), and runs again when a label changes.
- **`verify` takes 30 seconds or less on CI.** A repository with more to check makes its checks faster, not the target larger. One over passes, `craftz status` notes it, and the lessons say why it stays over. The step stops at 8 minutes and the job at 10. The stop guards against a hang and isn't the target. A change that reaches every test runs them beside `check` and `build` on two cores, so the stop sits above that run, with room for a run that misses the cache.
- **`browser`** runs `pnpm run test:browser` once for each merge to `main`, and by hand with `workflow_dispatch`. A package also calls it from its release, so a browser break stops the release. It installs only Chromium's headless shell, and runs `@playwright/test` at [the reference's version](#tools-playwright). Its target is 2 minutes. The step stops at 8 minutes and the job at 10, above a broad change's run, as for `verify`.
- **A failed `browser` run is fixed before the next change.** `craftz status` and `pnpm gone` say how the latest run on `main` ended. Where it isn't fixed, write down why.

**Ruled out.** `ubuntu-slim`, which runs four times slower. Moving slow tests to a nightly run, since a regression would show a day late. Requiring `browser` before a merge, until a repository's suite is steady under two minutes with no flaky run. Running `browser` on a pull request, since `workflow_dispatch` does that. Posting a `ci` status from `pnpm pr`, since a Claude Code cloud session's GitHub proxy refuses that write. Deleting a package's CI and required check, since what it publishes is built from what was pushed. Vite+'s remote cache, for now, since it's experimental, shares between CI runs but not yet with a laptop, and its reference server can't serve a private repository.

## Releases

A package is any repository whose `package.json` isn't private, like markz, prose and pagez, and every one releases the same way.

- [`releases-files`]{#releases-files}: a package has [the reference's package/](../reference/package/README.md) files, unchanged: the release workflow, `.github/notes.yml` and the `label` workflow. The fix writes them whole, and deletes a leftover `.github/release.yml`.
- [`releases-packing`]{#releases-packing}: a package packs `dist` with publint, strict, as `pack.publint: { strict: true }`. `files` is `["dist"]` and what the package reads as it runs, `prepack` is `pnpm run build`, and `publishConfig.access` is `public`. The fix writes the fields.
- [`releases-types`]{#releases-types}: a package's `pack` sets `dts: { generator: "oxc" }`, so `vp pack` writes the `.d.ts` files and fails on an export whose type isn't written out.
- [`releases-bundled`]{#releases-bundled}: our own packages bundle markz as a dev dependency, rather than depend on it. Each then releases on its own, and taking a new markz takes a release.

To release, run `pnpm craftz release X.Y.Z --notes "…"`, with what to change when upgrading as the notes. Merging the pull request it opens is the release. The workflow runs `verify`, stages the tarball on npm, tags the commit and publishes a GitHub Release. The owner then approves the staged version with 2FA, so a merge alone can't reach users.

### Release notes

There's no changelog file. Each pull request carries one label, which files it under a heading in the notes, and its title is its line.

- [`releases-labels`]{#releases-labels}: a package has exactly the labels from [.github/labels.json](../reference/.github/labels.json), since its notes are grouped by them. craftz's `align` writes them, and deletes the rest, like the ones GitHub adds to a new repository. Any other repository's labels are its own, like one its workflow files issues under, and craftz leaves them alone.

| Label | Heading | For |
| --- | --- | --- |
| `breaking` | Breaking | a change that needs users to update their code, including anything removed |
| `added` | Added | a new command, option, rule or warning |
| `fixed` | Fixed | a bug fix users would notice |
| `changed` | Changed | an existing feature working differently: faster, smaller, clearer, or on a newer tool |
| `docs` | Documentation | documentation readers use |
| `internal` | left out | tests, tooling, CI, the site, lessons and plan updates |

Pick the label by what it's for, not its name. Something new to learn is `added`, and the same thing working better is `changed`. Write a user-facing title for the package's users. A site or a tool has no release notes, so its pull requests need no label.

### Setting up a new package

`craftz new` writes the release files, and `align <repo>` makes the labels. On npmjs.com, add a trusted publisher for the repository and `release.yml`, with direct publishing and dist-tags unchecked. Publish the first version by hand, from outside the repository, since `npm` refuses to run where `devEngines` names pnpm.

```sh
pnpm pack && cd /tmp && npm login && npm publish ~/code/<repo>/amitkaps-<repo>-<version>.tgz --access public
```

## Docs

Explanations live in `@prose` comments, beside what they explain, and docs that span files live in `docs/`. Every repository has the same docs, so anyone finds the same things in the same places.

- [`docs-files`]{#docs-files}: `docs/` has `design.md`, `plan.md`, `development.md` and `lessons.md`, and a package's has `usage.md`. Each is in the `nav` of `docs/README.md`, and `README.md` links to `docs/`. The fix writes a first version of each one missing.

| File | Holds |
| --- | --- |
| `README.md` | what it is, a short example, the commands a user runs, and a link to `docs/` |
| `docs/README.md` | the docs in reading order: `nav` in its metadata, and a line for each |
| `docs/design.md` | what it is, why it's built this way, and what it isn't |
| `docs/plan.md` | what's next, then what works now |
| `docs/development.md` | only what's its own, linking these rules for what's shared |
| `docs/lessons.md` | what building it taught, each lesson what went wrong and what to do |
| `docs/usage.md` | a package's install and use, and a section for agents |

- [`docs-plan`]{#docs-plan}: the plan reads as [prose's current plan](https://prose.amitkaps.com/docs/usage.md#current-plan) says, and each step in its Next is a task, `- [ ]`. `craftz release` stops while a step is ticked, or the summary doesn't name the version, so the plan is current before each release. The fix turns a plain step into a task.
- [`docs-links`]{#docs-links}: a link from `README.md`, `AGENTS.md` or a doc into these rules, by their address, names an id or a heading they have. Each group of lessons links the principle in [Practice](#practice) it shows.
- **A lesson** is for what the next change would get wrong without it, in a few sentences. Put it under the principle it shows. If its group already says it, add the case there, and give the principle a check, a command or a line in `AGENTS.md`. Where that's craftz's to add, say so in the pull request.

A package's site is `prose build`, the repository read as a document. Docs are published at `/docs/<file>.md`, so a link works on GitHub and the site alike. Text the repository didn't write, like a test corpus, is marked `linguist-vendored` in `.gitattributes`, and `prose check` skips it.

**Yours.** Any other doc, like a grammar, in the `nav` too. A site has no `usage.md` unless it has commands to run.

### Agents

- [`docs-agents`]{#docs-agents}: every `AGENTS.md` opens with [the reference's](../reference/AGENTS.md) two sections, word for word, and `CLAUDE.md` holds only `@AGENTS.md`.
- [`docs-outline`]{#docs-outline}: `.gitignore` lists `outline.md`, which `pnpm outline`, `pr` and `gone` write, so two pull requests don't conflict on it. The fix adds it.
- [`docs-worktrees`]{#docs-worktrees}: `.gitignore` lists `.claude/worktrees`, where Claude Code's agents work in a worktree of the repository, so `git status` and the stop hook's untracked-files check don't see another change's files. The fix adds it.
- [`docs-claude`]{#docs-claude}: every repository has the reference's [.claude/settings.json](../reference/.claude/settings.json) and its hooks, [session-start.sh](../reference/.claude/hooks/session-start.sh) and [suggest-clear.sh](../reference/.claude/hooks/suggest-clear.sh), word for word. Its `attribution` is `false`, since `pr` writes each commit with the title alone, so Claude Code's lines for a commit have nowhere to go. The fix writes them whole.

The session-start hook installs, adds Chromium where the repository has Playwright, and prints one line on the session's Node, pnpm and browser. A cloud environment's setup is [cloud-setup.sh](../reference/cloud-setup.sh), pasted once. To see a page, run `pnpm craftz shot <url> <file.png>` and read the PNG.

**Yours.** Everything in `AGENTS.md` after the two shared sections.
