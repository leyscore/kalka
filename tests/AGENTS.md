# Tests

Where each kind of test goes, how to run them and how they work is in `packages/docs/development/testing.md`. Here are the rules people break.

## Placement

- A test sits at the same path as what it tests: `packages/<name>/tests/` for a package, `tests/app/` for `src/app`. `tests/e2e/` is sorted by what people do, and `tests/integration/` is for several packages together.
- `tests/engine` is closed: what is left in it, for the MCP server, the renderer and the tools, will move to the packages. `bun run check:test-homes` refuses a new file there. When you move one, take it off `tools/checks/test-homes/engine-baseline.txt` (`--write` does it) and see that `tools/dev/unit-tests/src/shards.ts` knows its new folder.
- In the tests of a package, `#<pkg>/*` is its source and `#<pkg>-tests/*` its helpers, as `#core-tests/*`. A new alias is declared in the `imports` of the package and in the architecture check (`tools/checks/architecture`).
- For the path of a file of the repository, such as one in `tests/fixtures`, call `repoPath` or `testPath` (`tests/helpers/paths.ts`). In a package, its helper `workspaceRoot()` goes up to the folder that has the lockfile. A path that climbs from `import.meta` is refused by `kalka/no-deep-parent-relative-paths`.
- A helper or a fixture stays with the tests that use it. It goes in `tests/helpers` or `tests/fixtures` once two owners need it. Tests of the MCP server are in `packages/mcp/tests`, with their helpers.
- User stories, which a person or an agent plays in the real interface with mouse and keyboard only and compares with Figma, are Markdown under `tests/user/<domain>/`; their reports go to ignored `scratch/user-sessions/`, and a fixed blocker or major finding gets a spec in `tests/e2e` (`tests/user/README.md`).
- A test written to look into something goes in `scratch/`, which Git ignores.

## Writing specs

- Test what the code does, not how it is written. In a browser test, act and look through the helpers of `tests/helpers`, not with `evaluate` and the store in the middle of the test.
- Check what became true, never a sentence, a prompt or a constant: changing words must not break a test. Use a button's name to find it, then check what it did. Do not work out the expected value with the code under test (`tests/app/ai/models/settings/onboarding/plan.test.ts`).
- Find things as people do: by role and name, then by label, then by text, inside the region they are in. When that is not enough, use `data-slot` or an attribute that means something, such as `data-node-id`. Do not add an attribute to the app for a test; `data-test-id` is for the borders with other programs.
- Count requests from Playwright, not with a variable in the page. To measure inside the page, keep a `JSHandle`, put back what you replaced, and dispose of it in `finally`; it does not live through a navigation. Look at a state that passes while the gesture is still going on.
- Put nothing on `window` for a test, neither in the types nor at run time.
- `bun run check:test-types` checks the types of tests, with `tsconfig.tests.json`. It reports errors in tests only; `bun run typecheck` does the sources.
- Make a layer or a color with the function the app uses (`createDefaultNode`, `colorToFill`). A partial object cast to the type hides the day a field becomes required.
- When a test cannot build the real thing, such as CanvasKit or an `EditorStore`, pass a partial object through `asDouble` (`#tests/helpers/doubles`). No other widening is allowed, and `kalka/no-broad-double-cast` refuses `as unknown as`.
- Pass a stand-in as an argument, or spy and restore. `mock.module()` is refused (`kalka/no-module-mocking`), because `mock.restore()` does not undo it and the next file gets the fake.
- Press editor shortcuts with `ControlOrMeta`, never `Meta`: the app's modifier is Control off macOS, so a `Meta` shortcut silently does nothing on Linux (`tests/helpers/canvas.ts`).
- Unit tests lay out in the desktop app's render host through the `bun test` preload `tests/helpers/layout/browser.ts`, so a checkout builds it before testing and Linux runs under `xvfb-run`; a test of what happens before layout installs `keepStoredLayout()` from `#core-tests/helpers/layout` (`packages/docs/development/testing.md`).
- A test that fails now and then waits for the wrong thing: find what, and do not raise its timeout. `bun test` never starts a package manager, which can take any time.

## Browser runs

- There is one `playwright.config.ts`. It starts the app, and the app starts its MCP server; a test starts neither.
- `bun run test` starts the app and `bun run test:storybook` starts Storybook. When you call Playwright yourself, `KALKA_TEST_SERVER` picks `app`, `storybook` or `all`. A server that already runs is used only with `KALKA_TEST_REUSE_SERVER=1`, never in CI and never to compare pictures, since it may serve other code. A second copy running at once needs its own ports, socket and discovery file.
- The offer to set up AI at the first start is already dismissed in the `storageState` of the config. A test that sets its own and opens the app without `?test` must dismiss it too, unless it tests the offer (`tests/e2e/settings/ai-setup-first-run.spec.ts`).
- A change of what the canvas paints comes with its pictures (`packages/core/AGENTS.md`, Renderer). Update only those that should change, look at them, and run the test once more without updating.
- Snapshots are per platform: refresh `*-darwin.png` locally, then the same specs' `*-linux.png` with the manual **E2E baselines** workflow, passing those specs as `specs`. Never write Linux snapshots on macOS (`.github/workflows/e2e-baselines.yml`).

## Desktop

- `bun run --cwd electron smoke` starts the packaged desktop app with its own profile and waits for the editor; CI runs it on every platform (`electron/AGENTS.md`). Never run UI tests against the production profile, Keychain entries or recovery data.
