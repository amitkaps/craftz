# Usage

craftz is used through its commands. Nothing in a repository imports it.

Each command is stated once, here, as the list item that opens its section, with how it's run and what it does. `craftz help` lists them from the installed version, and `craftz help <command>` prints its section, so the help is this page. Any repository has every command, and `craftz new` starts one. The last part, [Keeping every repository](#keeping-every-repository), is for whoever keeps them all, from a checkout of craftz.

## Install

```sh
pnpm add -D @amitkaps/craftz
pnpm exec craftz fix
```

It needs the Node that `engines` in its `package.json` names, the Node it's built and tested on. The first fix writes the `craftz` script, among the rest, so every command after it is `pnpm craftz <command>`, as `pnpm prose` runs prose.

## Reading the commands

- [`craftz help [<command>]`]{#help}: lists the commands, or prints what one does.

```sh
pnpm craftz help       # every command, with how it's run
pnpm craftz help deps  # what one does, from this page
```

`craftz help` reads this page from the installed version, as `craftz rules` reads the rules. `craftz --help` lists the commands too, and `craftz <command> --help` or `-h` prints one's section. A command stops, in one line and before it reads or writes a file, at an option it doesn't take, at the word `help`, and at a folder that isn't there. So `pnpm craftz fix help` never writes a folder called `help`.

In a terminal, `help` and `rules` show their Markdown in colour, without its marks, and wrap it to the window. Anywhere else, like a pipe, an agent's shell or with `NO_COLOR` set, they print the Markdown as it is.

## Reading the rules

- [`craftz rules [<id>|<part>]`]{#rules}: prints every rule, or one by its id, or one part with `Practice`, from the installed version.

```sh
pnpm craftz rules                 # every rule
pnpm craftz rules scripts-verify  # one rule, with its address
pnpm craftz rules scripts         # one part, then the page's opening and Practice
```

`craftz rules` prints [the rules](rules.md) from the installed version, so a repository reads the rules it's checked against, and nothing is fetched. Its links lead to the site, so they work outside the repository. A finding names its rule by id, so `craftz rules <id>` prints the rule it drifted from. A part is a second-level heading of the rules, named by its first word in lower case. It prints before the page's opening and `Practice`, so its rules come first. It costs less than half of the whole, so an agent reads the part it works in.

## Looking at a page

- [`craftz shot <url> <file.png> [--width <pixels>]`]{#shot}: saves a page as a PNG, with the repository's Playwright.

```sh
pnpm craftz shot http://localhost:3000 page.png
pnpm craftz shot http://localhost:3000 phone.png --width 390
```

An agent looks at a page it built with this, then reads the PNG. It uses the repository's `@playwright/test`, at [the reference's version](rules.md#tools-playwright), whose Chromium the cloud image ships. So it downloads nothing, and an agent has no reason to install a browser tool of its own. The page has to be running already. It waits for a page that renders in the browser, up to 10 seconds for the network to go quiet and 5 for something drawn. With nothing drawn, it saves the PNG and fails, saying so. It doesn't scroll, so content a page renders only on scrolling stays out of the picture. The file is full height, and 1280 pixels wide unless `--width` says otherwise.

## Checking one repository

- [`craftz check [--all] [<dir>]`]{#check}: runs every rule on a folder, the current one by default.
- [`craftz fix [<dir>]`]{#fix}: writes every fix that can be automated, then checks what's left.

```sh
pnpm craftz check          # this folder
pnpm craftz check ../markz # another one, with this folder's craftz
pnpm craftz check --all    # every difference a held rule has, not only its first
pnpm craftz fix            # write every fix, then check again
```

`craftz check` runs every rule on the folder's files, with the installed version's rules, and prints each drift as a warning, in markz's line, like `craftz: warning: tools-markz: …`. It exits 1 when anything has drifted. It reads no settings and asks GitHub nothing, so it needs no login. A rule the repository [holds](rules.md#holds) prints its warning with `; held:` and its reason, and doesn't fail. A held rule with several differences prints the first and the count of the rest, and `--all` prints each. It asks npm nothing, so it reads only the folder's files.

`craftz fix` writes every fix that can be automated. It lists each file it changed, then checks again and prints what's left to do by hand. A second run changes nothing. A fix can move versions, so run `pnpm install` next, then `pnpm run fix` for the format.

## The Vite config

`vite.config.ts` imports nothing from craftz. It writes out what the rules set: the `fmt` and `lint` blocks, a package's publint, types and platform, and the browsers a build targets. `craftz check` compares each value with the rules, and `craftz fix` writes in any that differs. `pnpm craftz rules tools-fmt`, `tools-lint`, `tools-browsers`, `releases-packing` and `releases-types` say what they hold.

## A site's Worker

```ts
export default {
  worker: {
    name: "prose",
    domains: ["prose.amitkaps.com"],
    assets: { directory: ".prose" },
    compatibilityDate: "2026-12-08",
    workersDev: false,
    previewUrls: false,
  },
};
```

A static site's `cloudflare.config.ts` names its Worker and its domains, and its `ship` script names the folder it serves. That's `.prose` for a prose site, and `dist` for one with an `index.html`, which Vite builds. It's cf's own format, with no import, and it writes out the compatibility date and turns `workers.dev` and preview URLs off, which `craftz check` compares with [the rules](rules.md#cloudflare-site). A site installs nothing from Cloudflare, since `craftz deploy` uploads the folder itself.

## Moving to a new craftz

- [`craftz upgrade`]{#upgrade}: moves the folder to the latest craftz, and runs its fix.

```sh
pnpm craftz upgrade
```

A new craftz brings its rules, and the versions of the tools it was tested with. `craftz upgrade` adds the latest craftz on npm, exactly, and runs that version's `craftz fix`, which writes what changed. Then it installs, writes the format, and checks again, printing what's left by hand. It exits 1 when anything is. Each release's [notes](https://github.com/amitkaps/craftz/releases) say what a repository has to change when it moves. Open the result as its own pull request, which runs `verify` with the new version.

## Deploying a site

- [`craftz deploy [<folder>]`]{#deploy}: deploys a built site, uploading a static site's folder, as its `ship` script runs it.

```sh
pnpm craftz deploy .prose
```

`craftz deploy` deploys the site the folder has built, and a site's `ship` script runs it, which is the Worker's deploy command. For a `cloudflare.config.ts`, it uploads the folder named after `deploy`, as `cf deploy` takes it, sending only the files Cloudflare doesn't have, then writes the Worker's domains and turns its other addresses off. It needs `CLOUDFLARE_API_TOKEN`, which Workers Builds sets, and `CLOUDFLARE_ACCOUNT_ID` where the token reaches more than one account. An app, a `cloudflare.config.ts` with SvelteKit's Cloudflare adapter, runs `cf deploy --prebuilt` on the Build Output the adapter wrote, with its own cf, and takes no folder.

## Pull requests

- [`craftz pr ("<title>" | --title "<title>") [--label <label>] [--body <text>] [--wait]`]{#pr}: writes the format and the generated files, commits, merges in `main`, verifies, then opens a pull request that merges itself once CI passes. Outside a package, it waits the seconds the merge takes. With a label, it prints what the label is for.
- [`craftz gone`]{#gone}: merges the branch's pull request if its checks passed, or says why it can't merge, deletes the local branches that merged and writes `outline.md`. It ends on `main`, pulled, unless your branch hasn't merged. A branch with commits no merged pull request holds is kept, even after GitHub deletes its copy, and named in one line with the command that deletes them all.
- [`craftz wait [--hook]`]{#wait}: watches the pull request open on your branch until it merges, or says why it can't. It only reports, and changes nothing. It stops after 25 minutes.

```sh
pnpm pr "<title>" --label added   # fix, commit, merge main, verify, push, and merge once CI passes
pnpm pr "<title>" --wait          # and wait for the merge, then switch to main
pnpm gone                         # delete the merged branches, and pull main
pnpm pr -- "-a title with a dash" # after --, everything is the title
pnpm pr --help                    # what pr does, as every command's --help and -h do
```

A repository's `pr` and `gone` scripts run `craftz pr` and `craftz gone`, and every change reaches `main` this way. A package's pull request takes one label for the release notes, and stops without one before anything is committed. A site or a tool takes none. The title is the argument or `--title`, and a title with no letters or digits stops before anything is committed. Every command prints its section for `--help` or `-h`. The bare word `help` is no request for help, as in git, so `pr` refuses it as a title.

Before it commits, `pr` formats and runs the generators `fix` runs, so a file a repository generates is written into the commit and `verify` only checks it's current. It leaves out `fix`'s lint fixes, since `verify` lints the same tree again, so a lint error that `fix` would mend fails `verify`, and `pnpm run fix` mends it. Before `verify`, `pr` fetches `origin/main` and merges it into the branch when `main` has moved, so `verify` runs on the tree CI will. On an open pull request, it first merges the commits GitHub's copy of the branch has, such as from its "Update branch" button, so the push isn't rejected. When either moves while `verify` runs, it merges again and runs `verify` again, so the pull request doesn't open behind. It merges and never rebases or force-pushes, and it does so when adding to an open pull request too. A conflict stops it before any push, names the files, and leaves the merge in the tree. Resolve them, commit and run `pnpm pr` again.

`--body` is the description. A run keeps it with the branch before `verify`, so a later run with the title alone opens the pull request with it. On a pull request that's open, `--body` replaces the description.

In a terminal, `verify`'s output shows as it runs. Anywhere else, `pr` saves it to a file and prints it only when `verify` fails, ending with the file's path. A warning that doesn't fail `verify` isn't printed.

A package's ruleset requires a branch that's up to date, so each merge puts every other open pull request behind. `ci` still runs on one that's behind, but it can't merge until its branch has `main` and `ci` passes again. GitHub's auto-merge doesn't update it. `pr` does, when it waits for it, with `--wait` or a new title on its branch, and when it runs again with its title.

Outside a package, `verify` is the gate, as [CI](rules.md#ci) says. The ruleset requires no check, so the pull request merges within seconds of opening, and `pr` always waits for it. It ends on `main`, so the rest of this section is a package's.

In a package, without `--wait`, start the next change while CI runs, without committing it, and run `pr` again with its title. If the last pull request hasn't merged yet, `pr` waits for it, then starts the new one from `main`. A wait stops at a failed check, a conflict or a draft, which nothing merges. A pull request with a conflict gets no `ci` run until the conflict is resolved. On a branch whose pull request is open, `gone` says why it can't merge and what to run, as its last line. It says nothing of other pull requests, so two agents don't pick up the same one. End a session with `--wait`, so it ends on `main` with `outline.md` written, which the next session's `AGENTS.md` imports. Both `gone` and `--wait` write it only where prose is installed.

A branch made again under a merged pull request's name is a new one. `pr` renames it after the title, with its commits, so each branch has one pull request. A branch `pr` names keeps the folder of the one it leaves, like `claude/`. One that still carries that pull request's commits starts a new branch from `main`, and stops if it has commits made since, saying how to move them. A title that's already open, like a release's `vX.Y.Z`, adds the change to that pull request, from any branch.

`pr` first deletes the local branches that merged. A branch merged when its last commit is a merged pull request's, or it's on `main` and no other worktree has it checked out. So has one whose branch on GitHub is gone, when a pull request merged from there holds the commit. One whose branch on GitHub is gone with a commit no merged pull request holds is kept, since it may be the only copy. See what it holds with `git log origin/main..<branch>`, and delete it with `git branch -D <branch>` only once none of that is wanted. When `main` has commits GitHub's lacks, `gone` and `--wait` move them to a branch, `main-kept-<commit>`, say its name, and set `main` to GitHub's.

Claude Code runs `craftz wait --hook` in the background at the end of each turn, as the reference's [settings](../reference/.claude/settings.json) set up. So an agent needn't wait for a merge. It runs where the agent is working, and says nothing when the branch has no open pull request, or when it merges. It wakes the agent for a conflict, a failed check, a closed pull request, a branch that's behind or auto-merge that's off. It also wakes it when it stops at its time limit, or after GitHub can't be read three times in a row. It says each once for a commit. A draft wakes it for a conflict, a failed check or a closure, and the watch ends quietly once its checks have passed, or at the time limit.

## Clearing temporary folders

- [`craftz clear [--list] [--all]`]{#clear}: removes the temporary folders craftz made that a run has left, and says what clears, what stays and why.

```sh
pnpm craftz clear --list   # what clear would remove, and why
pnpm craftz clear --all    # and a kept folder of any age
```

`craftz clear` removes a folder in the system's temporary one that starts with `craftz-`. It goes when the run that made it has gone, when it was kept and is an hour old, or at once with `--all`. It leaves a folder whose run is going, and any other name. It prints the folders that clear and the folders that stay, each with why, like a kept folder that clears in so many minutes, and `--list` prints the same without removing anything. `gone` runs it first, so it needs no one to remember it, and it prints a line only for a folder it removed.

## Releasing a package

- [`craftz release <X.Y.Z> [--notes "<text>"]`]{#release}: opens the pull request that releases the folder's package.

```sh
pnpm craftz release 0.5.0 --notes "What this release is about."
```

`craftz release` opens the `v0.5.0` pull request for the package the folder's `origin` names, with `version` set and auto-merge on. It works on GitHub, so it releases what's on `main`, whatever the folder has changed. It stops first unless `docs/plan.md` on `main` names the version in its summary and ticks no step, so update the plan before releasing. Without `--notes` it opens your editor for the summary, and without a terminal it stops and asks for `--notes`. Once it merges, approve the staged version on npmjs.com. It needs `gh` logged in.

When a run fails part of the way, run it again. An open pull request from `release-0.5.0` gets its label and auto-merge, and keeps its description. A pushed branch with the same change gets its pull request. `release` stops at a branch that holds another change, and names the command that deletes it.

## Writing the settings

- [`craftz settings [<dir>] [--check] [--yes]`]{#settings}: writes the settings on GitHub and Cloudflare that drifted, then reads them back.

```sh
pnpm craftz settings --check  # read them, and write nothing
pnpm craftz settings          # write what has drifted, then read it back
```

`craftz settings` writes what the rules set outside the files, for the repository the folder's `origin` names. That's the merge settings, the `main` ruleset and a package's labels on GitHub, and a site's Worker build settings on Cloudflare. It writes only what has drifted, then reads it back, and lists each setting as `fixed`, `still off`, `failed` or `left`. It exits 1 unless everything is fixed. Running it again finishes what a failed run left.

It needs `gh` logged in as the owner, and `cf` for a site's Worker. Classic branch protection on `main` isn't craftz's, so it asks before removing it. Where there's no one to ask, like in a script, `--yes` removes it.

## What's live

- [`craftz status [<dir>] [--log] [--notes] [--timing]`]{#status}: reads what's live: CI, pull requests, npm, the release, and a site's build and addresses.

```sh
pnpm craftz status          # CI, pull requests, npm, the release, and the site's build, addresses and audience
pnpm craftz status --notes  # and the latest release's notes
pnpm craftz status --log    # and the latest build's log
pnpm craftz status --timing # and what the last pull requests took, and why slow ones were slow
```

`craftz status` reads what the repository has out in the world, where `check` reads its files and `settings` its setup. It lists the latest run on `main` of each workflow, the open pull requests, and for a package the version npm serves next to the one in `package.json`, and its latest release on GitHub. The summary that opens the release's notes prints after the lines. So does a note on a newer craftz, on a `verify` or a `test:browser` that took longer on CI than [its target](rules.md#ci). A note never fails. It asks npm, and with no answer in a few seconds, there's no note. For a site, it lists the Worker's latest build, with its outcome, commit and deploy command, whether the domain answers and `workers.dev` doesn't, and whether the site is public or internal, behind Access. When the latest build isn't a success, its line also names the live one, the last that succeeded. Each line is marked `✓` or `✗`, and it exits 1 when any is `✗`. `--timing` adds what the last 30 merged pull requests took, from CI's runs and the pull requests, and why each slow one was slow. It then gives the median of each CI step over recent runs, with the slowest. A run or build still going isn't a failure, and neither is a version waiting to be released. A build still going after 20 minutes is stuck, and fails.

Use it after a merge or a release, to see that CI, the deploy and npm went through. `--notes` prints the release's notes in full. `--log` prints the build's log, which is where a failed deploy says why. It needs `gh` logged in, and cf logged in for a site. No repository installs cf, so craftz runs a `cf` on the PATH when it's the reference's version, and otherwise has pnpm fetch that version.

## What's installed

- [`craftz deps [<dir>]`]{#deps}: says what the install holds: packages, size, and which direct dependency brings them.

```sh
pnpm craftz deps  # packages, size, and which direct dependency brings them
```

`craftz deps` weighs what `pnpm install` put on disk in the repository. It prints the total, then a line for each direct dependency, with its packages, their size and its three biggest. A package two of them bring is counted once, as shared, so the lines add up. It also lists the versions pnpm kept from older installs, which are on disk but not in the install, and a fresh install removes them. It's a report, so it never fails on a size. Run it before adding a dependency and after, to see what it costs.

## Starting a repository

- [`craftz new <name> [--package] [--site static] [--private] [--internal] --description "<text>" [--push]`]{#new}: starts a repository that follows the rules, in a folder of the current one.

```sh
pnpm dlx @amitkaps/craftz new example --package --description "What it is, in a sentence."
pnpm dlx @amitkaps/craftz new example --site static --internal --description "…" --push
```

`--package` publishes it to npm, and `--site static` deploys a static site on Cloudflare. Either, both or neither, which is scripts run on a laptop. An app starts from base. `--private` makes the GitHub repository private, and `--internal` puts a site behind Cloudflare Access. [The axes](design.md#axes) say what each means. new writes `./example` in the folder it's run from, installs, runs `verify` and makes the first commit. `--push` also creates the repository on GitHub and writes its settings. It ends with a list of what's left by hand, like connecting the Worker. It needs nothing installed but Node and pnpm.

## Logins

The commands use the logins `gh` and `cf` already have, so there's no token to keep. `check`, `fix` and `rules` need neither. `settings`, `status`, `pr` and `new --push` need `gh`, and a site's settings and status need `cf`.

`gh auth login` logs in to GitHub, as the owner. `cf auth login` logs in to Cloudflare, for the Workers' build settings. When the login sees more than one account, craftz uses the one named like the GitHub owner, and `CLOUDFLARE_ACCOUNT_ID` overrides it. A `pnpm ship` by hand picks none, so set the variable there.

## Keeping every repository

These are scripts in a checkout of craftz, not commands of the package, after `pnpm install`. They're for whoever keeps the repositories, and a repository needs none of them to follow the rules. align and bump need `gh`, and align writes the Worker settings only with `cf`. Each prints its section for `--help` or `-h`, before it reads `gh` or clones anything, and refuses an option it doesn't take, and the word `help`, so neither starts a run over every repository.

### Aligning every repository

```sh
pnpm align                 # every repository, to the latest craftz
pnpm align markz           # one repository, to the latest craftz
pnpm align markz --local   # the same, but nothing leaves the laptop, and settings are only read
pnpm align --candidate     # every repository, to this checkout, packed, before it's released
```

align clones each repository's `main` into a temporary folder and installs it, runs `craftz upgrade`'s steps, writes the lockfile afresh, then runs `verify`. A fresh lockfile drops what nothing installs any more, and moves the nested packages within pnpm's wait, as the tools move. It opens a pull request with auto-merge on, writes the GitHub and Worker settings, and waits for the merges. Each step runs for every repository before the next starts, and prints a dot to stderr as each one ends it, or `✗` for one that fails. A report follows. It gives each step's time for each repository, and each version that moved and where. Then it lists what's left by hand or failed, and each dependency a repository tells pnpm to leave, with its reason. Then each merge prints a dot as it lands. Then each checkout beside craftz is brought to `main`, pulled, with its merged branches deleted, and the report says what it did with each. One with uncommitted changes, or on a branch that hasn't merged, is kept as it is. A repository whose files and lockfile are already in line gets no pull request, and a failed one keeps its clone and log for a look. Run it after each release.

`--local` stops before the push, so a clone can be read or compared with another run. It reads each repository's settings and lists what has drifted, without writing them.

A step that fails on what's left to do by hand, `fix` or `verify`, doesn't stop the run. So one run lists craftz check's findings and the count of lint and type errors for every repository.

`--candidate` packs this checkout and moves every repository to it, locally, before a release. What each one leaves by hand is what the release's notes say to do. It also starts a trial repository with the packed craftz, as `craftz new` would, runs its `verify` and names its folder. Run it before `craftz release`.

### Moving the reference

```sh
pnpm bump
pnpm bump --push --take pnpm,node
```

The reference pins the versions every repository uses, like Vite+, tsrs and cf, so they move only when craftz's reference does. bump moves it to the newest versions pnpm's one-day wait allows. It lists the workflows' actions that have a later major, like `actions/upload-artifact`. It also lists the tools it moves only when told to that have a newer version, which are pnpm and the Node floor. Then it runs craftz's fixes from source against them. On its own it's a preview, which pushes nothing. `--push` opens craftz's pull request, and `--take` names the listed tools to move with it, everywhere the reference states them. Run it before a release, so the release carries them, then `pnpm align` takes them to the others. It ends with a `Next` section, one instruction for each thing left, so whoever ran it knows whether to release or to act first. A new major under `Left for review` never blocks a release, and a failure or a change under `By hand` does.

## For agents

What an agent working in a repository that uses craftz should know, as a snippet to copy into its instructions.

```md
Run `pnpm craftz rules <part>` before changing how this repository builds, checks, deploys or releases, and `pnpm craftz rules <id>` for the rule a finding names. Don't change the toolchain, scripts, versions or deploys in this repository alone. They come from craftz.
```
