# Kalka lint rules

Rules for Oxlint that this repository needs and no plugin had. `src/plugin.ts` lists them, and `oxlint.json` at the root turns them on. `bun run lint` applies them, `bun run --cwd tools/checks/lint test` tests them.

## Test and type policies

- `no-module-mocking` refuses to replace a whole module in a test, with Bun, Vitest or Jest. Spy on a function or pass a stand-in. It sees the call itself and a renamed import, not a function passed around under another name.
- `no-reduce-accumulator-copy` refuses a `reduce` that copies its result at each step with `Object.assign`, `Array.from` or an array method, which gets slow as the list grows. `oxc/no-accumulating-spread` does the same for `...`. A copy of fixed size, as `slice(0, 2)` or `slice(-2)`, is fine. The rule reads the code, and cannot know how long a list is.
- `no-widen-then-assert` refuses a constant declared with a wide type and then asserted narrower in the same function: declare it as what it is. It does not follow types across functions or files.

## Maintenance

Some rules began as those of another project, which [NOTICE](./NOTICE) credits with its license. They are ours to maintain: nothing updates them. When you change one, add a case it must refuse and one it must let through.

The tests run the real Oxlint on small files through `tests/helpers/lint.ts`, which also fails when Oxlint could not read the file or its settings.
