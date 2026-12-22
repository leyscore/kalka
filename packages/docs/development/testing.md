---
title: Testing
description: Where a test goes, how to run it, and what a good one checks.
---

# Testing

## Where a test goes

With the code it tests. A test that opens a browser is not for that reason a test of the whole app, and one that imports two packages still belongs to one of them: the one whose promise it checks.

| What it checks                                        | Where it goes                                         |
| ----------------------------------------------------- | ----------------------------------------------------- |
| A package                                             | `packages/<name>/tests`, in the same folders as `src` |
| The app's services and state                          | `tests/app`, in the same folders as `src/app`         |
| The desktop app's own process                         | `electron/tests`                                      |
| The browser extension                                 | `extension/tests`                                     |
| A tool of the repository                              | `tools/<group>/<name>/tests`                          |
| Several packages that must agree, with none in charge | `tests/integration`                                   |
| What a person does in the app                         | `tests/e2e`, by activity                              |
| The components in Storybook                           | `tests/e2e/storybook`                                 |
| The real Figma                                        | `tests/figma`                                         |
| A story to play by hand, or by an agent with a mouse  | `tests/user`, in Markdown                             |

So `packages/core/src/text/outlines.ts` is tested by `packages/core/tests/text/outlines.test.ts`. A large file can have a folder of tests instead of one.

`tests/engine` is what remains of an older layout: the tests of the tools, of the MCP server and of raster drawing. It may only shrink. `bun run check:test-homes` refuses a new file there, and expects you to take a file you moved off its list.

## Running tests

| To run                                         | Command                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| One file                                       | `bun test packages/core/tests/text/outlines.test.ts`                          |
| Every unit test but the slowest                | `bun run test:unit:quick`                                                     |
| Every unit test                                | `bun run test:unit`                                                           |
| One group, such as `core` or `vue`             | `bun tools/dev/unit-tests/src/run.ts core`                                    |
| One browser test                               | `KALKA_TEST_SERVER=app bunx playwright test tests/e2e/layers --project=kalka` |
| Every browser test of the app                  | `bun run test`                                                                |
| Storybook                                      | `bun run test:storybook`                                                      |
| Against Figma, open with `bun run figma:debug` | `bun run test:figma`                                                          |
| The desktop app, packaged                      | `bun run --cwd electron smoke`                                                |

While you work, run the files you affect. Leave the whole suite for the end.

### Once per checkout

Packages find each other through what they built, so run `bun run build:packages` first, and again after changing a package that another one uses.

Unit tests lay out designs in a real Chromium: a windowless Electron that starts with the first test that needs it. Get it ready with:

```sh
node electron/node_modules/electron/install.js
bun run --cwd electron build:render-host
```

On Linux it needs a screen, even a false one: put `xvfb-run -a` before the command. A test about what happens before layout calls `keepStoredLayout()`, from `#core-tests/helpers/layout`, and needs none of this.

Large `.fig` files come through Git LFS. If one fails to open as "invalid zip data", run `git lfs pull`.

### Two checkouts at once

Playwright starts the app itself, from the folder you are in. It uses port 1420, and 7600 for the MCP server. A second checkout needs its own:

```sh
KALKA_TEST_SERVER=app KALKA_TEST_PORT=1482 KALKA_TEST_MCP_PORT=7682 \
  bunx playwright test tests/e2e/layers --project=kalka
```

`KALKA_TEST_REUSE_SERVER=1` takes a server that already runs, which starts faster. Make sure it serves this checkout: Playwright cannot tell.

## Writing a test

**Check what someone would notice.** A test fails when the app is wrong, and passes through any rewrite that keeps it right. It does not compare the wording of a message, repeat a list from the code, or work out the expected value with the function under test. When you claim that the panel shows a change, look at the panel, not at the document behind it.

**Use the app as a person does.** Find a button by its role and name, and click it. Setting up a document through the editor is fine; doing the very thing you test that way is not. Reach into the page only through the helpers in `tests/helpers`, each of which does one named thing. If you need another, add it there.

**Leave nothing behind.** Files of one group share a process, so a global you replaced or a database you left open breaks someone else's test. If a file passes alone and fails with its group, that is why, and `bun run test:unit:isolated` confirms it. Playwright fixtures clean up by themselves, so prefer them to shared pages.

**Build data with the real makers**, such as `createDefaultNode`, rather than an object forced to fit the type. Helpers and files that one package needs stay in its `tests`. Next to a font or a design from elsewhere, say where it came from and under which license.

**Do not wait for time to pass.** Wait for the thing you expect. A longer timeout hides a flaky test without fixing it. Speed is measured by [benchmarks](./app-benchmark), not by tests with a stopwatch.

## Pictures

Some tests compare the canvas with a saved picture. They catch what no other test does, so a change that moves pixels needs one. Look at the difference before you accept it, and update only the pictures that should change:

```sh
KALKA_TEST_SERVER=app bunx playwright test tests/e2e/canvas/boolean-visual --project=kalka --update-snapshots
```

Never loosen the tolerance to make one pass. Text differs from one system to the next, so there is a set for macOS and one for Linux. The Linux set is made by the **E2E baselines** workflow on GitHub, not on your computer.

## When a result makes no sense

- **The browser runs old code.** Vite keeps its own copy of built packages, and a new build does not always replace it. Delete `node_modules/.vite` and run again.
- **A large `.fig` test timed out.** It does that when the computer is busy. Run it alone before you believe it.
- **Dozens of tests say that layout needs the render host.** The two commands above were not run, or `xvfb-run` is missing.
