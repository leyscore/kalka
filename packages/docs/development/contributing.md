# Contributing

Everything a pull request needs is in [`CONTRIBUTING.md`](https://github.com/leyscore/kalka/blob/main/CONTRIBUTING.md): setup, commits, and the checks to run. The rules for the code are in [`AGENTS.md`](https://github.com/leyscore/kalka/blob/main/AGENTS.md) at the root and in the folders it lists. They are written for coding agents, and hold for people too. Read the one at the root, then the one of the folder you are about to change.

To find your way, start with [Architecture](./architecture), then [Testing](./testing).

## Running things

| Command                | What starts                               |
| ---------------------- | ----------------------------------------- |
| `bun install`          | Nothing, but it comes first               |
| `bun run dev:portless` | The editor, at `https://kalka.localhost`  |
| `bun run dev:desktop`  | The desktop app, which follows your edits |
| `bun run storybook`    | Every component in its states             |
| `bun run docs:dev`     | These pages                               |

## Writing these pages

These pages are for people who build on Kalka or change it. How to use the app is explained on [kalka.design](https://kalka.design).

Some pages are written by the code: the command line, the MCP tools, the keyboard shortcuts, the design JSX, layers and CSS, and the Vue SDK. Do not edit those. Change the description next to the code, then run `bun run generate:authoring-reference`; the SDK pages are made as the site builds. `bun run check:docs` says when a page is behind, or a link leads nowhere.

For the rest, write what is true today and leave out plans. An example must run: the TypeScript ones in the SDK pages are type-checked by `bun run docs:build`.
