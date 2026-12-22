# Contributing

Thank you for wanting to improve Kalka. For a question or an idea, start a [discussion](https://github.com/leyscore/kalka/discussions). For a bug you can show, open an [issue](https://github.com/leyscore/kalka/issues). For a security problem, write to us [in private](https://github.com/leyscore/kalka/security/advisories/new).

Before a large change, ask first. It saves you from writing something that is already under way.

## Setup

You need [Bun](https://bun.sh) and Git LFS, which holds the `.fig` files the tests use.

```sh
git clone https://github.com/leyscore/kalka.git
cd kalka
bun install
bun run build:packages
bun run dev:portless
```

The editor is then at `https://kalka.localhost`. The first time, a tool called Portless makes a certificate for that address and asks to trust it; `bunx portless doctor` helps when it does not work. In a Git worktree the address starts with the name of the branch, so two versions can run side by side.

- `bun run dev` serves the same at `http://localhost:1420`, without the certificate.
- `bun run dev:desktop` opens the desktop app, and `bun run package:desktop` makes an installer for your system. It is unsigned unless you give it keys (`electron/AGENTS.md`).
- In a [Dev Container](https://containers.dev/), everything is installed for you, except that the desktop app does not run there.

## Making a change

[Architecture](packages/docs/development/architecture.md) shows how the parts fit. [`AGENTS.md`](./AGENTS.md) maps the folders and gives the rules for code, and many folders have an `AGENTS.md` too. Read the ones on your way: people and coding agents follow the same.

Then:

- Keep to one subject. A cleanup you come across is welcome, in a pull request of its own.
- Add a test, or change one. [Testing](packages/docs/development/testing.md) says where it goes.
- If people will notice the change, add a line under `Unreleased` in `CHANGELOG.md`.

If a push takes long and you changed no `.fig`, `git push --no-verify` skips the upload check of Git LFS.

## Quality checks

```sh
bun run check
bun run format
bun run test:unit
bun run test
```

`check` covers types, lint, documentation, packages and more, and takes the longest to go through. While you work, run only what you affect. CI runs its own on every pull request.

## Pull requests

Someone who does not know your change should understand it from the page alone.

### PR title

In English, in the same form as [a commit](#commit-messages), and about what changes: `fix: export a frame with no fill`, not `fix: bug`. It becomes the commit in the history.

### PR body

The template has four headings. Keep them.

- **Summary**: what was wrong or missing, for whom, and what happens now. A few sentences.
- **What changed**: the one to three decisions that a reviewer should know. The list of files is already on GitHub.
- **AI assistance**: the models that helped to write it, or `None`. You do not need to share prompts.
- **Validation**: what you ran, and what came out. Say also what you could not run.

A picture says more than a paragraph when the interface changes. Write in English; names, logs and quotes stay as they are. Take out the comments of the template, and finish the page before you open it: a pull request with `TODO` in it is not ready.

CodeRabbit reads each pull request and may ask for a clearer page. That is about the page, not about you. We close pull requests that nobody could review, that have nothing to do with Kalka, or that a machine sent with no one behind it. If yours was closed by mistake, there is an [issue form](https://github.com/leyscore/kalka/issues/new/choose) for that.

### Several that depend on each other

Open each one against the branch of the one before it, and say so in the summary. When a lower one changes, bring the ones above up to date before asking for a review.

## Commits

### Commit messages

A commit says what it does in one line: `type(scope): description`. The scope is optional.

| Type                                   | For                               |
| -------------------------------------- | --------------------------------- |
| `feat`                                 | Something people can now do       |
| `fix`                                  | Something that went wrong         |
| `perf`                                 | Something faster, or lighter      |
| `refactor`                             | The same thing, written otherwise |
| `docs`, `test`, `build`, `ci`, `chore` | What the name says                |

Write it as an order, `keep the selection after a paste`, in less than 100 characters and without a full stop. Names keep their capitals: MCP, CLI, HTML, Tailwind. The reason goes below, after an empty line. A release is `Release vX.Y.Z` and nothing else.

CI checks every commit you add, and the title. To check them yourself:

```sh
bun run check:commits --last
bun run check:commits --from origin/main --to HEAD
```

If one fails, `git commit --amend` changes the last, and an interactive rebase the ones before. Do that on your own branch only.

### Attribution

Write with an AI assistant if you like. You are the author, and you answer for the result.

Credit people with `Co-authored-by`. Do not credit an assistant that way, and take out the signature or link that some add to a message: the pull request already has a place to say it. The settings in `.claude` turn that off for Claude Code. CI refuses a commit that names a known assistant as an author. Notices of code that comes from elsewhere always stay.
