# Design

craftz is one way to build, check, deploy and release a repository, as a package each one depends on. It's also the repository that shows it working. This page is the design as a whole. [The plan](plan.md) says which parts are built so far, and in what order the rest comes.

## What it is

A package, `@amitkaps/craftz` on npm, that each repository depends on, the way a project depends on Vite+. A repository holds its own code and a few short files that point to craftz. The package holds the rest.

- **The rules.** [The rules](rules.md) say what every repository does the same way and why, each under an id. `craftz rules` prints them from the installed version.
- **The checks and fixes.** Each rule has a check, and a fix where one can be automated. `craftz check` runs them in a repository's `verify`, and `craftz fix` writes the fixes.
- **The reference.** [reference/](../reference/README.md) holds the files a repository is compared with, like the workflows, the editor settings and the pinned versions. A fix copies from there.
- **The settings.** `craftz settings` checks and writes what lives outside the files, like the `main` ruleset, the labels and each Worker's build settings.
- **The deploy.** A static site's Worker config is written as cf's is, and `craftz deploy` deploys a site the way that config says.
- **The start.** `craftz new` writes a repository that passes the rules from its first commit, from any folder, as `pnpm dlx @amitkaps/craftz new`.

It's opinionated, and built for one setup: Vite+, pnpm, Node 26, GitHub and Cloudflare Workers. It doesn't try to fit another, since every choice it makes rests on that setup.

It's built with `vp pack` and released like markz and prose. It follows its own rules, so it's also the first repository they're tried on.

## Why

Each repository used to make the same choices on its own, and they drifted. There were four ways of protecting `main`, three copies of one release workflow, and one script name running two commands. A choice made once is paid for once.

Then the choices were kept in one repository and copied into the rest. Every repository held copies, like `pr.ts`, `gone.ts`, the release workflow, CI's Label step, the `fmt` and `lint` config and the editor settings, and that one repository checked and moved them. Each new repository added more copies to keep in line. An agent read the rules by fetching a page, which hands it a summary, not the text.

A package removes both. A repository checks itself against the version it installs, and `craftz rules` prints the rules from that version, with no fetch. A new choice reaches every repository as a version bump, which each takes in a pull request of its own. A repository that's behind still checks clean against its own version, so nothing breaks before it moves.

## One rule, one check, one fix

Each rule has one implementation. [The rules](rules.md) word it once, as a list item that opens with its id. [src/rules/](../src/rules/) holds its check and, where it can be automated, its fix, under the same id. A test fails if either has an id the other doesn't. `craftz check` and `craftz fix` run the rules in a repository, and align calls the same code in each clone, with no second copy of any rule. That's the property to protect as craftz grows.

A rule is yes or no. It has one right answer, so a repository meets it or drifts, and a reader never picks between options. Where a tool keeps a repository from the answer, the repository holds the rule, as [errors, warnings and notes](#errors-warnings-and-notes) say. A rule never grows a second answer for it.

The files a rule compares with are in [reference/](../reference/README.md), laid out as a repository has them. A version, a strict option or a workflow is read from there, not written out twice, so the rules can't disagree with the example.

craftz owns a repository's conventions and its lifecycle commands. Vite+ and each framework keep their own build and compiler behaviour, and craftz connects them without redoing it.

## The commands

Each command is stated once, in [usage](usage.md), as the list item that opens its section, and `craftz help` prints them from there. A test fails if src/cli.ts runs a command usage doesn't state, or usage states one it doesn't run, so the list can't drift. The README links each one.

Each command acts on one repository, the one it's installed in, except `new`, which starts one. What acts on every repository at once isn't in the package, as [Every repository at once](#every-repository-at-once) says.

`ship` stays the deploy verb, as the `ship` script, so the command and the script don't share a name. pnpm runs a script before a command of the same name, so a command called `ship` would run the deploy.

## Axes

What a repository must have follows from four axes. Each is read from where it already lives, so none is declared twice, and each varies on its own.

| Axis       | Values               | Read from                                             |
| ---------- | -------------------- | ----------------------------------------------------- |
| publish    | package, or none     | `package.json` isn't `private`                        |
| deploy     | static, app, or none | the Worker config, and whether it has code of its own |
| audience   | public or internal   | Cloudflare Access, for each site                      |
| repository | public or private    | GitHub                                                |

- **Publish.** A package is published to npm, so its audience there is public. A private npm package would be a fifth value, and none is needed yet.
- **Deploy.** A site deploys to a Cloudflare Worker. One whose `cloudflare.config.ts` names no code to run is static, whatever builds its files, like [a prose site](rules.md#a-static-site) or a Vite page. cf's `entrypoint` makes it an [app](rules.md#an-app), and so does a wrangler config, since a framework's adapter can set wrangler's `main` itself.
- **Audience.** A site is internal when Cloudflare Access covers its domain, as [Internal sites](rules.md#internal-sites) says. Audience applies only to a site.
- **Repository.** Whether the code is public is separate from whether the site is. A private repository can have a public site, and a public repository an internal one.

A package can have a site, like markz and its docs. A repository with neither is scripts run on a laptop.

What each value gets:

| Axis                | Gets                                                                 |
| ------------------- | -------------------------------------------------------------------- |
| publish: package    | `vp pack`, the release workflow, a release-notes label               |
| deploy: static      | Cloudflare's plugin with `assetsOnly`, `cf deploy --prebuilt`        |
| deploy: app         | the adapter, `wrangler types`, and wrangler's deploy while it's held |
| audience: internal  | its other addresses off, and Access's policy checked                 |
| repository: private | no `LICENSE`, and never named in craftz                              |

A static site's files can come from anywhere, like `.prose` as `publicDir` or Vite's own pages, and nothing about the deploy changes. The axes don't overlap, so there's nothing to choose between. The deploy axis is the one that could, and the Worker config settles it, since code to run makes it an app. So no repository ever writes its type down.

Some pairs meet badly, and they're allowed, with what's lost said where it applies, rather than a rule forbidding them. A package in a private repository can't have npm's provenance, and `new` says so. A private repository's rulesets need a paid GitHub plan, which this account has.

When cf can deploy SvelteKit, only `craftz deploy` changes, and the app needs no change of its own.

## No edits by line

A fix never edits a file by its lines. Regular expressions depend on how a file is laid out, and most fixes that missed a real repository missed there. Each file a rule reaches is one of three kinds, and none needs a line edit.

- **Files craftz owns** are written whole, from [reference/](../reference/README.md) and the repository's axes, and checked for an exact match. They're the workflows, `.github/notes.yml`, `.vscode/` and `pnpm-workspace.yaml`. What a package adds to CI, like publint or a size budget, goes in `verify`, so CI is the same everywhere.
- **Code the repository writes** is parsed, never run. `vite.config.ts` writes out its `fmt`, `lint`, pack and browsers, and the check reads each value where it sits. The fix writes a value at its key, or adds the block, and leaves one the config works out. A static site's `cloudflare.config.ts` is read the same way, for its Worker's date and addresses, and `craftz.config.ts` for the holds and the code-health record.
- **JSON** is parsed. `package.json` holds the versions, and `tsconfig.json` writes out its compiler options.

Markdown is read by its headings, like `AGENTS.md`'s sections, since a heading is the structure. A fix that moved repositories off an old layout is deleted once every repository is past it, so the edits don't pile up.

## Configs written out

`vite.config.ts` and `tsconfig.json` write out every value the rules set, so each reads whole, and a repository builds without craftz installed. A package packs for Node, or for `"neutral"` with the rules' browsers when it runs in browsers too. A site Vite bundles targets the browsers. `craftz check` compares each value, and a release that moves one, like the browsers, reaches a repository as the fix align writes into it.

There used to be a plugin, `craftz()`, that filled these in from the installed version. Nothing in a repository's files then showed its format, lint or pack, and they changed with craftz's version unseen. A plugin's `config` hook also wins over the repository's own config without a word, so the plugin had to fail on every conflict. With `proseWrap: "preserve"` in the config and `"never"` from a plugin, oxfmt used the plugin's.

`cloudflare.config.ts` went the same way. It called `site()`, which set a Worker's compatibility date and turned its other addresses off, so a static site's deploy config broke without craftz installed. Now it's cf's own format, with the date and addresses written out, and `craftz deploy` parses it, as the rules do.

## Files that stay in the repository

GitHub reads workflows and `.github/notes.yml` from the repository, the editor reads `.vscode/`, and pnpm reads `pnpm-workspace.yaml`. These stay as files, but short ones whose steps call craftz's commands, so they rarely change. craftz owns them, and each repository checks its own against the version it installs. `craftz check` compares them with the installed version's, and `craftz fix` writes them whole.

They aren't reusable workflows, which would version separately from the package. The release workflow keeps npm's trusted publishing as it is.

## Fixes you can predict

`craftz fix` is deterministic, so running it twice changes nothing the second time. It lists each file it changed and each problem it couldn't fix.

## Settings, never secrets

`craftz settings` writes the `main` ruleset, the merge settings, the labels and each Worker's build settings. It uses the logins `gh` and `cf` already have, so craftz holds no token. The workflows need none either, since npm trusts the release workflow and Cloudflare builds through its GitHub app. A site's own secrets, like an app's API key, belong to that site, and craftz never reads or writes them.

It writes remote state, so it's held to more than a file fix.

- `craftz settings --check` only reads.
- It writes only what the rules own, like the ruleset named `main` and the release labels, and leaves the rest alone.
- It asks before deleting anything it didn't create, like classic branch protection.
- After writing, it reads the settings back. Done means the settings now match, not that the API took the write.
- When one write fails partway, like GitHub's landing and Cloudflare's not, it lists what changed and what's still off. Each write is idempotent, so running it again finishes the job.

## Releases

Each repository names craftz at an exact version, as it does every shared tool, so an install never moves it, and moving it is a pull request. A release's label says what that pull request asks of a repository.

- **Patch:** nothing changes for a repository. The rules' wording changes, or a check gets a fix, and a repository that passed still passes.
- **Minor:** `craftz fix` makes the change on its own, like a new line in a managed file or a new rule with a fix.
- **Breaking:** a repository needs a change by hand, or the release changes how a repository deploys or what its GitHub or Cloudflare settings are. Those two are breaking even when `craftz fix` could make them, so they're always read before they land.

While craftz is below 1.0, a minor release plays the breaking release's part, as it does for markz and prose.

Every change to the rules is a release, with its 2FA approval. craftz's site shows the latest, and the installed version is what binds a repository. Small changes wait and go out together.

A repository is checked against the version it installs, never craftz's latest. Checking against the latest would fail a pull request that passed `verify` on a laptop. `craftz status` notes a newer release, as a note that never fails, and moving to it is the repository's own pull request.

## Errors, warnings and notes

A finding is one of three, each printed in markz's line, as prose and markz print theirs: `craftz: warning: tools-markz: …`.

- **A warning** is drift from a rule. It fails `craftz check`, so it fails `verify` and the pull request, unless the repository holds the rule. A held rule's warning ends with `; held: <reason>`, and `check` still passes.
- **A note** says something worth knowing with nothing drifted, like a newer craftz, a `verify` over its target or a beta that's graduated. It never fails.
- **An error** is a command that can't run, like `craftz rules` given an id no rule has. It always fails.

A repository can't turn a rule off, and can't make its warning a note. It can hold a rule, which lets that rule's warning pass, and only a rule craftz marks as holdable, one a tool can block, like a tool's version or the deploy. A hold on any other rule is an error. The hold lives in the repository it holds, so adding or dropping one is that repository's own pull request, with no craftz release. A hold whose rule stops drifting is an error until it's taken out, so none outlives its reason.

A hold is a field in the repository's `craftz.config.ts`, from a rule's id to its reason, which says when to look again. The file is parsed, never run, so it holds only literals. Holds were in `package.json` once, and [`tools-craftz-config`](rules.md#tools-craftz-config) says why they left. An option to `craftz()` was ruled out, since `check` would have to load `vite.config.ts` to find it.

```ts
export default {
  hold: {
    "tools-typescript":
      "svelte-check accepts TypeScript 5 and 6 only. Move when its peer range takes 7.",
  },
};
```

A note that reads npm, like a newer craftz or a graduated beta, is `status`'s, not `check`'s, so a `verify` never waits on npm. It's left out when npm can't be reached.

An app that deploys with wrangler while cf can't build it holds `cloudflare-config`. Its `wrangler.toml` is its own until the hold goes, and no rule describes it.

## Versions come with craftz

Each craftz release carries the versions of the tools it was tested with, like Vite+, TypeScript, prose and markz, in [the reference](../reference/package.json). `craftz upgrade` adds the latest craftz and runs its `craftz fix`, which writes them into the repository, so moving craftz is the one change that moves the rest. A tool's new major is a breaking craftz release.

## Every repository at once

Each repository checks its own files in CI, with `craftz check` against the craftz it installs, so nothing needs to check them from outside. What's left is moving every repository to a new craftz, and its settings, which CI can't read or write without a login. So two scripts run on the laptop, never in the cloud. They're in this repository, not commands of the package, since they serve whoever keeps the repositories, and a repository needs neither to follow the rules.

- `pnpm align` runs `craftz upgrade` in each repository, opens a pull request and writes the settings.
- `pnpm bump` moves the reference to the newest versions, in craftz's own pull request, before a release.

align works in a fresh clone of each `main`, never a checkout. Each repository has one branch named `align`, which a later run updates, so running it again never opens a second pull request. It opens a pull request only when `verify` passes, and one that fails leaves its clone and log. It ends with a report, with each repository opened, updated, already in line or failed. `--local` stops before the push and only reads the settings, so a run can be read before anything leaves the laptop.

In each clone it takes `craftz upgrade`'s steps, so the new version's `craftz fix` runs, and the rules that apply are the ones the repository moves to. It only moves a repository to a released craftz, so a change in this repository reaches nobody until it's released.

align holds no rules of its own. It finds the repositories by the GitHub topic `craftz`, which writing a repository's settings adds. So a new repository joins when its settings are written and leaves when it's archived, and no list in craftz needs a pull request. The list takes private repositories too, searching as the `gh` login align needs, and their names stay in the terminal and in each one's own pull request, so craftz never names a private one.

## No cycle

prose depends on craftz, and craftz's site depends on prose. Both are devDependencies, like markz and prose. craftz's package depends on neither. It takes Vite+ as a peer, since `new` formats with it, and a repository has it already. Cloudflare's plugin is the repository's own, which its config imports. A fresh checkout builds from released versions, which a clean clone and install must prove. craftz's first version is published by hand, as every package's is.

## Browser tests run after the merge

`browser` runs on `main`, not on each pull request, as [CI](rules.md#ci) says. On a pull request its result came after the merge, so it gated nothing, and nobody read it. On `main`, `craftz status` and `pnpm gone` show the latest run, so a break is seen. A break can still land and deploy, since a site's deploy runs `verify` only. That's accepted while suites still flake, since requiring one that fails a quarter of its runs would stop every merge.

## What AGENTS.md holds

Every agent loads `AGENTS.md` in every session, so its shared sections are short. They point at the rules, say how a change reaches `main`, and give each principle in [Practice](rules.md#practice) in a line, since agents skipped what they had to fetch. "Prose" names the first edit to a `.md` file or a `@prose` comment as the moment to run `prose rules`, since "before writing prose" was skipped. It mentions `outline.md` and doesn't import it, since an import cost every session 6k to 20k tokens and agents never opened it unprompted.

## What it isn't

- **Not an app framework.** Vite+ and each framework keep their own build, and craftz connects them.
- **Not a template.** Nothing is copied and left to drift. `craftz new` builds from the reference, and `craftz check` keeps checking afterwards.
- **Not a monorepo.** Each repository stays its own, with its own releases. More are coming, like a browser, and each keeps its own.
- **Not a place for preference.** A repository can't opt out of a rule. When a tool can't support one yet, the check is held, with a reason and a condition for looking again.

Ruled out:

- **Installing from GitHub.** Node won't strip types from a file in `node_modules`, so craftz would commit its built JS. npm builds on release instead.
- **Copies checked from one place.** That's how the rules were kept before craftz, and the checking is the admin this removes.
- **A GitHub organization.** The repositories stay on the account.
- **Using Void.** Its shape is borrowed, like reading the type from the project, and the framework isn't. Void runs apps, while craftz keeps repositories.
- **Stylelint for a repository's CSS.** A design system's rules are its own tokens and allowlist, so each would be a custom plugin rule, while the tests already parse `<style>` blocks with Svelte's parser and hold each rule by its id. Rules about markup, components and contrast could not move, so two systems would hold one design system. It would also be the first lint tool outside Vite+, with `postcss-html` for Svelte. Its one gain, problems shown in the editor, isn't used. Biome overlaps oxlint and oxfmt, `@eslint/css` brings in ESLint, and Lightning CSS has no rules. Look again when oxc ships CSS lint, which would run in `vp check`, or when the editor is used.
- **`cf deploy` for a static site.** It serves the domain, `_headers` and `_redirects` as `craftz deploy` does, tried on rc.1. But it takes the folder as an argument, rejects `assets.directory`, and needs cf installed, which brings workerd, a third of a site's install. Every site would install more, to save one file.
- **A command named `ship`.** It would share its name with the deploy script.
