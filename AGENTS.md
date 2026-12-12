# AGENTS.md

craftz — one way to build, check, deploy and release.

## craftz

This repository follows [craftz's rules](https://craftz.amitkaps.com/docs/rules.md). Before writing a command or a test, or changing the toolchain, scripts, versions, CI or deploys, run `pnpm craftz rules <part>` for the part you touch. Each part prints followed by `practice`, the rules for any change. `pnpm craftz check` names each rule this repository has drifted from, by id. craftz sets the shared core, which is what a rule names, like the shared tools' versions and settings. A rule changes in craftz, never here alone. The rest is yours to add to, like its libraries and its own lint rules, plugins, ignore patterns, scripts and workflows. Each part's **Yours.** line says what's yours in it. `pnpm craftz upgrade` brings a new release, and `pnpm craftz fix` writes what can be automated. Where a tool blocks a rule, add a hold in `craftz.config.ts` with its reason, as `pnpm craftz rules holds` says.

Read these before writing code. `pnpm craftz rules practice` says why for each.

- **Write the spec first.** What's right is written as a grammar, a rule or a failing test before the code. Settle a disagreement by fixing the wrong side, never by loosening the check.
- **Draw the boundaries first.** Write down what's out of scope, with reasons, and the limit on each cost, like size or `verify`'s time.
- **Measure before changing.** Time each part, then change the one the measure points to.
- **Don't repeat yourself.** Write each rule, value and step once. Share code when the second copy appears, and make a repeated step a command.
- **One name, one meaning.** Each concept has one name, and a name that gains a second meaning is split.
- **Make wrong code fail to compile.** Give a value with one maker a type only that maker returns, and parse data into it where it comes in. Pass the whole thing before branding it.
- **Parse, don't match text.** Read a file with its language's parser, never a regular expression over its text.
- **Build only what gets used.** Make the smallest thing that gets read, and watch whether it is.
- **Try it on the real thing.** Run a change where it will run, like the real files, the packed tarball or the other tool itself.
- **Have a way to verify.** Each thing that matters has a check that runs on every change. Build the check first where none exists.
- **Silence is the failure.** A check fails where it can't be sure, and code catches only the error it expects.

The parts are `tools` (Vite+, pnpm, versions, holds), `scripts`, `cloudflare`, `github` (with CI), `releases` and `docs` (with agents). `pnpm craftz rules` prints all of them.

- craftz owns `.vscode/`, `.claude/`, `pnpm-workspace.yaml`, a package's CI workflow and these two sections. `pnpm craftz fix` rewrites them, so don't edit them here.
- Before starting a change, run `pnpm gone`. It deletes the branches that merged, then switches to `main` and pulls, so the change starts from what's live. It stays on a branch that hasn't merged.
- Open a pull request with `pnpm pr "<title>"`, and in a published package add `--label <label>`, one of `breaking`, `added`, `fixed`, `changed`, `docs` or `internal`, with the title as its line in the release notes. It writes the format and the generated files, commits, merges `main` in when it has moved, runs `pnpm run verify`, pushes and turns on auto-merge. Don't run verify first. A merge conflict stops it before it pushes, so resolve it, keeping both changes, commit and run `pnpm pr` again. Ask when the two contradict each other. When verify fails, fix what it found and run `pnpm pr` again. Nobody pushes to `main`.
- In a repository that isn't a package, that `verify` is CI. `pnpm pr` posts `ci` on the commit it passed, waits the seconds the merge takes, and ends on `main`, so each change starts from there. A pull request opened any other way, as with `gh` or GitHub's own tools, has no `ci`, so it can't merge until `pnpm pr` runs on its branch.
- In a package, CI runs on GitHub, and the pull request merges by itself once it passes. Don't wait for the merge, and add `--wait` to a session's last change. Keep one pull request open per session. Start the next change on the same branch without committing it, then run `pnpm pr` with the new title. It waits for the open one to merge, then starts the new one from `main`. To fix the open one first, set the new work aside with `git stash --include-untracked`.
- A pull request is yours when you're on its branch, and `pnpm gone` says why it can't merge and what to run. Don't fix any other, since another agent may be on it. In Claude Code, a hook watches the one on your branch after each turn. It only reports, and wakes you if the pull request can't merge by itself, so don't poll it, subscribe to it or offer to watch it.
- `pnpm craftz status` says what's live. `pnpm craftz help <command>` says what a command does, for the version installed. So does `--help` after a command or script, as in `pnpm pr --help`. After any other script, never write the word `help`, since it reads as that script's argument.
- Run tools through `pnpm run …` and `pnpm exec`, not global installs. Run one test file with `pnpm test <file>`, since `pnpm exec vp test` skips the repository's `test` script. To see a page you built, run `pnpm craftz shot <url> <file.png>` and read the PNG, rather than installing a browser tool.
- When a test fails once and passes on a re-run, it's flaky, and the cause is the bug. Find what the test waits on or shares, and fix that. Never re-run it, retry it or skip it to get a green run.
- A lesson in `docs/lessons.md` is for what the next change would get wrong without it, so a change that went as planned adds none. Before adding one, read the group it belongs under. If a lesson there already says it, add this case to that lesson, and give its principle a check or a rule, or say in the pull request that craftz needs one.

## Prose

Explanations go in `@prose` comments, and every Markdown file is prose too.

- Run `pnpm prose rules` once before your first edit to a `@prose` comment or a `.md` file, and again after the conversation is summarized. A code change counts only when it changes what the comment states, so a rename or a lint fix doesn't.
- After writing prose, run `pnpm prose check`. It fails on a long summary or sentence and on ideas joined into one, as on a folder with no `README.md`. Rewrite for the reader, never just to quiet it.
- `outline.md` is the repository as a tree, each file with its `@prose` summary. `pnpm pr` and `pnpm gone` write it. Before you search for code by what it does, read the part of it for the folder you expect it in.

## This repository

- A rule is worded once, in [docs/rules.md](docs/rules.md), as a list item that opens with its id. Its check and its fix are in [src/rules/](src/rules/), under the same id. `pnpm craftz rules <id>` prints one.
- [reference/](reference/) holds the files the rules compare against, laid out as a repository has them. Change a file there, not a copy of it elsewhere.
- To release craftz, follow the steps in [docs/development.md](docs/development.md#release), in order. Don't start at `craftz release`, since the steps before it are what its notes say.
- Never name a private repository in the docs, code, commits or pull requests. This repository is public. Say "a private repository" and describe what it is instead.
