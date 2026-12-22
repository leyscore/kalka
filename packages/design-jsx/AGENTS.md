# Design JSX

Kalka's design JSX: the elements (`Frame`, `Text`, …) and the trees they build, paint and effect helpers, design variables, the prop schema and authoring reference, component transforms, the string renderer, and `sceneNodeToJSX`/`selectionToJSX` export.

Rules:

- Depend only on `@kalka/scene-graph` and `@kalka/emit`. Engine work the renderer needs — icon lookup, SVG path conversion, vector node creation, and layout — comes in through `DesignJSXServices` (`src/render/services.ts`). Core binds them in `packages/core/src/design-jsx/renderer.ts` and exports the bound `renderJSX` and `renderTree` from `@kalka/core/design-jsx`.
- A design JSX string goes through `src/source/` (compile and evaluate) to a tree (`src/tree/`), and `src/render/` draws the tree. `src/fields/` turns props into scene fields as rules that run in order: a property is one more rule there and one more name in `src/schema/properties.ts`. `src/values/` holds what a prop can be given: colors, paints, effects, and variables.
- `src/behaviours/index.ts` says what each Reka UI element is; rendering, export, completion, and the reference all read it.
- `src/streaming/` parses JSX as it streams in and shows the static subset as trees without evaluating expressions; Core's `packages/core/src/design-jsx/preview/` stages and records those trees on the canvas.
- JSX export (`src/export/`) collects typed props through `props.ts` and prints them with `@kalka/emit`'s JSX builders; never build JSX from string fragments.
- `src/reference/authoring.md` is the source of the shared authoring reference. Run `bun run generate:authoring-reference` after changing it or the schema; never edit the generated copies.
- Tests that need icons, layout, or the bound renderer live in `packages/core/tests/design-jsx` (existing ones still in `tests/engine/render/jsx`); tests of trees, parsing, schema, and export live in `packages/design-jsx/tests`.
