# Kalka

Kalka: a design editor whose canvas is real HTML and CSS. Vue 3 app; each artboard is a sandboxed iframe the browser lays out and paints; an SVG overlay draws the editor's feedback. The browser is also the only layout engine, off screen too. CanvasKit (Skia WASM) remains for raster export, thumbnails and boolean geometry. Electron desktop app, also runs in the browser. Bun workspace monorepo. Forked from OpenPencil.

Every folder in the map below may have a guide of its own. **Before you change a file, read this page and the guide of its folder.** Paths are given from the root of the repository. How to set up, commit and open a pull request is in `CONTRIBUTING.md`.

## Map

| Folder                 | What is there                                                                                                                                                                  | Guide                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `packages/scene-graph` | The document in memory: layers, variables, instances, geometry, undo, hit testing, colors, and the table between layers and CSS                                                | `packages/scene-graph/AGENTS.md`  |
| `packages/engine`      | Heavy computing in Rust, compiled to WebAssembly                                                                                                                               | `packages/engine/README.md`       |
| `packages/dom-css`     | Layers to HTML, CSS, Tailwind, React, Vue and Storybook, and HTML and CSS to layers                                                                                            | `packages/dom-css/AGENTS.md`      |
| `packages/emit`        | Writes the code that exports produce, from syntax trees                                                                                                                        | `packages/emit/README.md`         |
| `packages/design-jsx`  | The JSX that agents and scripts draw with                                                                                                                                      | `packages/design-jsx/AGENTS.md`   |
| `packages/kiwi`        | Figma's binary encoding. It knows nothing of layers                                                                                                                            | `packages/fig/AGENTS.md`          |
| `packages/fig`         | `.fig` files and Figma's clipboard, to layers and back                                                                                                                         | `packages/fig/AGENTS.md`          |
| `packages/pen`         | Reads Pencil's `.pen` files                                                                                                                                                    | `packages/pen/README.md`          |
| `packages/core`        | The editor without a screen: actions, tools of agents, file formats, fonts, lint, the running of layout, raster export with Skia. No DOM here                                  | `packages/core/AGENTS.md`         |
| `packages/vue`         | The canvas, and components, composables and messages without a look                                                                                                            | `packages/vue/AGENTS.md`          |
| `packages/cli`         | The `kalka` command                                                                                                                                                            | `packages/cli/AGENTS.md`          |
| `packages/mcp`         | The MCP server, over stdio and HTTP, with Core's tools                                                                                                                         | `packages/mcp/AGENTS.md`          |
| `packages/harness`     | A Node process that runs coding agents for the chat                                                                                                                            | `packages/harness/AGENTS.md`      |
| `packages/docs`        | Developer documentation, not online                                                                                                                                            | `packages/docs/AGENTS.md`         |
| `src`                  | The app: services and state in `src/app`, screens in `src/views`, interface in `src/components`. Its `@tauri-apps/*` imports run on Electron, through `src/app/platform/tauri` | `src/AGENTS.md`                   |
| `electron`             | The desktop shell and its installers                                                                                                                                           | `electron/AGENTS.md`              |
| `extension`            | Kalka Snapshot, a Chrome extension that copies part of a page as layers                                                                                                        | `extension/AGENTS.md`             |
| `server`               | The server people can host themselves. AGPL-3.0, with an npm install and tests of its own, which the checks here leave out                                                     | `server/README.md`                |
| `tests`                | Tests of the app, and of packages together                                                                                                                                     | `tests/AGENTS.md`                 |
| `tools`, `.github`     | Checks, generators, releases, CI                                                                                                                                               | `tools/AGENTS.md`                 |
| `plugins/kalka`        | The Claude plugin: the skill for agents, and the MCP server it starts                                                                                                          | `packages/core/AGENTS.md` (Tools) |
| `assets/demo`          | The lessons that `/demo` opens                                                                                                                                                 | `tools/AGENTS.md`                 |
| `assets/brand`         | The logo                                                                                                                                                                       | `assets/brand/README.md`          |

## Commands

Start with `bun install`, then `bun run build:packages`: packages, docs and Storybook find each other through what that builds. Build again after a change to a package that others use.

| Command                                                       | What it does                                                                                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run dev:portless`                                        | Serves the app at `https://kalka.localhost`, and a worktree at an address with its branch's name, so several can run                              |
| `bun run dev`                                                 | Serves it at port 1420, for Playwright and the desktop app. Its MCP server wants port 7600: set `KALKA_DEV_MCP_PORT` if an installed Kalka has it |
| `bun run dev:desktop`                                         | Runs the desktop app                                                                                                                              |
| `bun kalka --help`                                            | Runs the command line from source                                                                                                                 |
| `bun run format`                                              | Formats, and sorts imports                                                                                                                        |
| `bun run check`                                               | Runs every check but the tests                                                                                                                    |
| `bun run test:unit`, `bun run test`, `bun run test:storybook` | Run the unit tests, the app in a browser, and the components (`tests/AGENTS.md`)                                                                  |

A pull request is ready when `check`, `format`, `test:unit` and `test` have passed.

## Packages

- Import what a package exports, never a file inside it. `bun run check:arch` refuses the rest, and also keeps the DOM out of Core, app services out of views and shared interface code, and the inside of the properties panel in that panel.
- Inside a package use its alias: `#core/*`, `#vue/*`, `#fig/*` and so on for sources, `#core-tests/*` for test helpers, `@/` in the app. One `../` is fine, two are not (`kalka/no-deep-parent-relative-imports`). List a new folder of tests in the `lint:structure` script, or no rule reaches it.
- Take `Color`, `Vector`, `Fill`, `Effect`, `SceneNode` and the like from `@kalka/scene-graph`. `bun run test:type-shapes` finds a type written twice.

## Code

- Look for what exists before writing: in the folder, in the packages above, then in the dependencies. `bun run test:dupes` refuses copied code.
- Put a file with the feature it serves. When a feature needs several, give it a folder with short names, `selection/container.ts` rather than `selection-container.ts`. Names are in kebab-case, except Vue components in PascalCase and their composables in camelCase.
- Split a file before it reaches about 600 lines.
- No `any` and no `!`. Narrow with a guard, or make the type say what is true.
- Randomness comes from `randomHex`, `randomInt` and `randomIndex` in `@kalka/scene-graph/random`. Ids of layers and variables come from the graph, those of component properties from `createComponentPropertyId()`.
- Check with Valibot whatever comes from outside: files, clipboard, network, storage, arguments of tools. Parse JSON inside the schema with `v.parseJson()`, so that bad JSON and a bad shape fail alike (`kalka/no-unvalidated-json-parse`). Zod stays where a library asks for it.
- For lists and objects use `es-toolkit`, unless one native call does it or the code runs for every frame (`kalka/prefer-es-toolkit`). For events, focus, timers and storage in the browser use VueUse, for colors `culori`, for Base64 `js-base64` directly (`kalka/no-hand-rolled-base64`), for long text in code `dedent`.
- Long prompts are Markdown files, next to the code that sends them.
- A component keeps no changing state at the level of its module: two of them would share it.
- Copy nested values with `structuredClone` or the copy helpers of the scene graph.
- What runs in browsers keeps to the ones Kalka supports, listed in `src/app/shell/support/baseline.ts`. `cli`, `mcp` and `harness` run in Node and are free of that.
- Additions to `Window` go in `src/global.d.ts`, or in the `global.d.ts` of the package. Something that may be missing is typed as optional.
- `IS_TAURI` says whether this is the desktop app. The name dates from Tauri, and it is true in Electron.

### Libraries

Read the documentation of the version we use before calling something you do not know, and see whether the project already wraps it. Where the two differ, the installed types are right.

| Library                                           | Start here                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| Vue                                               | https://vuejs.org/llms.txt                                               |
| VueUse                                            | https://vueuse.org/functions                                             |
| Reka UI                                           | https://reka-ui.com/llms.txt                                             |
| Tailwind CSS, Tailwind Variants                   | https://tailwindcss.com/docs, https://www.tailwind-variants.org/llms.txt |
| Motion, for Vue                                   | https://motion.dev/llms.txt                                              |
| Valibot                                           | https://valibot.dev/llms.txt                                             |
| es-toolkit                                        | https://es-toolkit.dev/llms.txt                                          |
| Electron                                          | https://www.electronjs.org/docs/latest                                   |
| Tauri, for the shape of the interfaces we imitate | https://v2.tauri.app/llms.txt                                            |
| CanvasKit                                         | `canvaskit-wasm/types/index.d.ts`, in `node_modules`                     |

## Tests

`packages/docs/development/testing.md` says where a test goes and what makes a good one, and `tests/AGENTS.md` has the rules. In short: a change in behavior comes with a test of what people would notice, a change of pixels on the canvas comes with a picture, and a change of CSS in the interface is looked at in both themes.

## Changelog and documentation

- A change that people will notice gets one line under `Unreleased` in `CHANGELOG.md`, in the present tense: what they can do now, or what no longer goes wrong. Leave out tests, tooling, rewrites, and bugs that no release had. A fix to something still unreleased goes into the line that announces it.
- Git keeps both sides when two branches edit the changelog, so a merge can leave the same line or heading twice. Read `Unreleased` through after one, and run `bun run check:changelog`.
- Before a release, compare `Unreleased` with what the last tag did rather than with the commits, and move changes to public exports and saved files under `Breaking changes`. Released sections stay as they are.
- `README.md` presents Kalka, `packages/docs` explains how it works, and guides like this one give rules. Update the one your change makes wrong. Plans and notes go in `scratch/`, which Git ignores.

## Commits and pull requests

`CONTRIBUTING.md` has the rules and the reasons. What agents get wrong most:

- A commit and the title of a pull request read `type: what it does`, in English, as `fix: keep the selection after a paste`. Check with `bun run check:commits --last`.
- An assistant is named in the "AI assistance" part of the pull request, and nowhere else: no `Co-authored-by`, no signature, no link to a session. People and notices that are already credited stay credited.
- Say which commands you ran and what they answered. A check you skipped is worth a line too.

## Reviewing

- Read around the change: who calls it, what the folder already has, what the tests hold. The most useful remark is often that a function exists.
- Report a bug with the steps that show it and what it costs. Say so when something is only a preference, or when you could not run it.
- Before you repeat a remark, look at the commits and answers that came since. Check what a bot suggests like anything else.
- Some odd behavior is on purpose. A key and a preference are saved in two places, for instance, and one can fail: the app reports a partial save, and that is right.

## These guides

- A guide holds rules that someone would otherwise break. Each is short, and ends with what proves it: a check, a file, a test. When a check can enforce it, write the check and drop the rule.
- A rule is written once, here if it holds everywhere, else in the guide of its folder. Explanations go in `packages/docs/development`.
- List a new guide in the map. `bun run check:docs` looks for it.
- [`figma-use`](https://github.com/dannote/figma-use) helps to compare with the real Figma (`packages/core/AGENTS.md`, Figma API). Its code is old: do not take it as an example.
