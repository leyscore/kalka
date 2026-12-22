# Core

What Kalka does with a document, for the app, the CLI, and the MCP server alike: editing, the Figma and Kalka APIs, tools, clipboard, files, and drawing with Skia. It builds on scene-graph, pen, kiwi, and fig. Nothing here may need Vue, the app, or a page: check that a browser global exists before using it.

- Other packages import the root or a subpath from `exports` in `packages/core/package.json`. When something is missing there, export it; do not reach into `src`.
- CanvasKit runtime loading is centralized in `@kalka/core/canvaskit`. Headless raster export may dynamically load `canvaskit-wasm/full`; elsewhere `import type` and pass CanvasKit in.
- Drawing and input share preview-aware geometry through `@kalka/core/geometry`, built on Scene Graph matrices. Use it for world/screen transforms, inverses, bounds, and handle placement.
- Copies of part of a document, such as previews, history snapshots, and exports, come from `extractPageContext` or `extractExportGraph` in `packages/core/src/io/subgraph.ts`, not another copier. Pass `componentSets` when instances must switch variant and `shareTables` for a read-only view rebuilt often (`packages/core/tests/io/subgraph.test.ts`).
- Undo for structural AI and MCP edits records only what an edit touches with `captureDocumentChange`: the edit's page is copied up front, and another page or the document node the first time `SceneGraph.observeNodeChanges` reports it about to change, so code that writes into a node directly calls `willChangeNode` first. Copies share values rather than deep-copying, so values must be replaced rather than written into, apart from the child lists, source metadata, and override maps it copies (`packages/core/tests/editor/history/document-change.test.ts`).

## Layout

- Core computes no layout: `computeLayout` and `computeAllLayouts` go to the browser engines installed with `installLayoutEngine`, latest first, and without one layers keep their geometry. A new environment that lays out installs a `BrowserLayoutEngine` over a page of its own rather than computing boxes (`packages/core/src/layout/browser.ts`, `packages/docs/development/architecture.md`).
- Run layout on pages that code created, such as those of the demo or an import, before anyone sees them, and only on the page or subtree concerned.
- Typing or dragging a size makes that axis Fixed and leaves the other as it was. Focusing the field changes nothing, and the new mode and size are one undo step.

## Fonts

- A document's `interVersion` picks its Inter: `3.19` for documents and pastes from Figma, which lays text out with it, `4` otherwise. Look a text's faces up through `fontFamilyKey(family, graph.interVersion)` or `collectNodeFontFaces(node, graph.interVersion)`, and name them in pages and files with `cssFontFamily`, so every Inter is `Inter` there and only the document's own reaches its pages (`packages/core/src/text/inter.ts`, `packages/core/tests/text/inter.test.ts`).

## Components and instances

- Components, sets, and instances are outlined in purple, `COMPONENT_PURPLE` in `packages/vue/src/canvas/svg-overlay/look.ts`.
- Kalka Fresh, the built-in library, is built from HTML definitions in `packages/core/src/library/fresh/` into one fixed revision (`FRESH_LIBRARY_REVISION`, bumped by hand when a component changes); its builder and insertion use the Figma API, so they are exported from `@kalka/core/tools`, not `@kalka/core/library`, whose source ships to Bun consumers. A component paints only with the colour roles of `colors.ts`, names its permissive source, and ships that source's licence and notice files in `licenses/` and a line in `CREDITS.md` (`packages/core/tests/library/fresh/catalog.test.ts`).
- The canonical text library assets are hashed as (`packages/core/src/library/canonical.ts`) is a file format: a different text for the same layer makes every published library look modified. Write speed may change there, the text may not (`packages/core/tests/library/canonical.test.ts`).
- Instances follow their component through `packages/core/src/editor/component-sync.ts`. App code never copies a property to them. To copy a nested value such as fills, use the copy helpers of scene-graph.

## Vector conversion

- `packages/core/src/vector/vectorize/` prepares the image and turns the returned SVG into layers. Calling a service, and its keys and settings, belong to the app (`src/app/editor/vectorize/`). What a service returns is not trusted: limit its size, and check that a download link is HTTPS and on the service's own host.

## Tools (AI, MCP, CLI, WebMCP)

- A tool is one `defineTool` call in the folder of its subject under `packages/core/src/tools/`, listed in the registry (`registry.ts`). The contract is in `schema.ts`: a Valibot `input`, how the tool runs, and, when an interface should not offer it, `exposure`. Offering a tool and being allowed to run it are separate: ask `isToolExposed()` first, then check the permissions.
- Argument types come from `input`, and what a tool may do from its `execution`. Do not write either a second time, nor lists of tool names.
- The chat gets its tools through `packages/core/src/tools/ai-adapter.ts`, bound to the open document in `src/app/ai/tools/index.ts`. MCP and WebMCP read the same `input`, so a schema that JSON Schema cannot express fails for them.
- A synchronous tool that changes only properties or variables runs through `packages/core/src/editor/history/atomic-tool.ts` whoever calls it: all of its changes are kept, as one undo step, or none. Tools that are async or change the tree cannot use it.
- How to write design JSX is explained once, in `packages/design-jsx/src/reference/`, with examples that tests run. Prompts include that text and never restate it. After a change there, run `bun run generate:authoring-reference`, which rewrites the copies in the skill and the docs; `check:docs` fails when they are out of date.
- The installable agent skill is maintained in `plugins/kalka/skills/kalka/`. Changes to agent-facing APIs, CLI/MCP behavior, or design authoring must update affected skill examples, prompts, and public documentation in the same change. Keep examples valid in their actual execution environment; do not advertise library exports as scripting globals unless exposed there. Prefer runtime discovery and canonical references over duplicated API/tool inventories.
- Tools that only the MCP server has: `packages/mcp/AGENTS.md`. How the app registers tools for WebMCP: `src/AGENTS.md`.

## Editor

`createEditor()` (`packages/core/src/editor/create.ts`) puts together an editor: its state and signals, its canvases, and its commands, which `session/actions.ts` collects from one module or folder per subject. The `Editor` type is whatever it returns. A new command goes with those of its subject. Modules reach each other through the `EditorContext` they are given, never through the app or Vue.

- Change the selection with `ctx.setSelectedIds()` and the tool with `ctx.setActiveTool()`, or from the app with commands such as `select()`, `clearSelection()`, and `setTool()`. Assigning to `state` skips the events that others wait for.
- Listen with `editor.onEditorEvent()`, or `useEditorEvent()` in Vue. `EditorEvents` in `packages/core/src/editor/types.ts` lists the events; those about layers come from the graph through `graph-events.ts`. A view of many layers, such as the layer tree, should update from these events, layer by layer.
- Grouping, booleans, frames around a selection, flattening, and everything about components are written once, in `packages/core/src/editor/structure/` and `packages/core/src/editor/components/`. The Figma API, the tools, and the app call that code, so that a layer lands in the same place whoever moves it.
- The properties panel shows copies of the selected layers (`packages/vue/src/editor/selection-state/nodes.ts`), which `node:previewUpdated` updates field by field during a drag. `useSceneComputed` does not react to previews, and must not: lists and catalogs would be computed again at every step. Whoever creates such a copy disposes of it.
- A size or position being dragged is a `beginNodePreview()`: `update` it on each step, then `commit` or `cancel`. It keeps the first value of every field it touches, layout's changes included, so a cancel is exact and a commit is one change. It ends by itself when the selection, the page, or the document changes; input that arrives later is dropped, not applied to the new selection. Close it even when the value is back where it started.
- A rotation being dragged is `setRotationPreview()`, announced by `rotation:preview-changed`. Escape ends the gesture: the angle is not kept, and the selection stays.
- `beginInteractiveEdit()` marks an edit under way, so that work such as the design check waits, and returns the function that ends it. Call that on every way out, errors included. An open undo batch does not mean the same thing. `isInteractiveEditing()` has to be called when needed: its answer changes, so do not copy it into another object.

## Kalka API

`KalkaAPI` (`packages/core/src/kalka-api/`) is what Kalka adds to the Plugin API, exposed to scripts as the `kalka` global next to `figma`.

- Keep `figma` Figma-shaped and put Kalka-only features on `kalka`, in the same style: methods and node-like handles with getters and setters, not parallel helper functions. Never add non-Figma members to `FigmaAPI` (`compatibility.ts`).
- Script runners get both globals only through `compileScript` (`packages/core/src/tools/analyze/eval/wrap.ts`); the `eval` tool, `kalka eval`, and app automation must not build their own `AsyncFunction`.
- Members take names, not internal ids, and write through the same scene-graph functions the editor's actions use, such as `behaviourFromSpec`; errors name what exists. Tools for the same feature wrap the `kalka` API rather than reimplementing it (`packages/core/src/tools/create/behaviours.ts`).
- A new member updates `packages/docs/programmable/cli/scripting.md` and the agent skill in the same change; tests drive it as scripts do, through `compileScript` (`packages/core/tests/kalka-api/`).

## Renderer

The canvas on screen is DOM (`packages/vue/src/canvas/dom-scene`). `SkiaRenderer` has no screen: it draws raster exports, thumbnails, previews and boolean geometry onto a surface it is given, and loads on demand (`packages/vue/src/canvas/offscreen.ts`).

### Invalidation

- `requestRender()` is for a change in the document, and moves `sceneVersion` and `renderVersion`. `requestRepaint()` is for what is drawn over it, such as a hover, and moves `renderVersion` alone. `requestRefresh()` is for a change that the canvas does not draw. A view of the document watches `sceneVersion`, or it would update on every hover.

### Paints

- `Brushes` (`packages/core/src/canvas/paint/brushes.ts`) holds the renderer's only paints. `fill` and `stroke` are loaded before a draw and emptied after it; `shadeWith` and `layerWith` set their paint whole, so nothing one draw set reaches the next.
- Fills and strokes share the shaders of `Gradients` and `FillImages` (`packages/core/src/canvas/paint`). `paintFills` and `paintStrokes` load and free them; the draw functions they call must not touch a brush's shader.
- What a layer is drawn, clipped and shaded as is a `Shape` (`packages/core/src/canvas/shape`). Use it through `withShape`, which frees the paths made for it.

### Caches

- A cache with a limit is a `ResourceCache` (`packages/core/src/cache/resource.ts`), which drops what was used least recently and frees it. Its owner chooses the keys and the unit of weight, and removes entries when a font or a page changes. Look with `peek()` when that should not count as a use. When `set` turns a value down, the caller still has to free it.
- Do not use it for what ends in another way: memos tied to an object by a `WeakMap`, requests in progress, pools, and paths that live as long as their layer.
- `packages/core/src/canvas/text/paragraph-inputs.ts` names the fields a paragraph is made of. Builders cannot read any other, and the cache compares these. A field added there needs a test that changes it. The renderer owns the paragraphs and frees them; drawing code only borrows them.

### Geometry and overlays

- Use `@kalka/core/geometry` for world/screen transforms, inverses, bounds, and handle placement instead of interpreting ancestor rotations or reflections independently.
- Label drawing and hit testing share `packages/core/src/canvas/labels/{layout,transform}.ts`, including unreflected label axes.
- Editor chrome sized in screen pixels (outlines, borders, carets, highlights) draws in the overlay pass, never in the scene, which is cached and scaled while navigating. `kalka/no-zoom-in-scene-drawing` enforces it.
- What is measured in screen pixels, such as an outline, divides by the zoom. The names of frames and sections keep one size at any zoom and end in an ellipsis when their layer is too narrow.
- The live overlay, with rulers, selection, and other people's cursors, is SVG, one file per subject in `packages/vue/src/canvas/svg-overlay/layers/`. On a ruler, the numbers of the selection take the place of the ticks they would cover.

### Visual coverage

A change to how something is drawn needs an image test, since checking calls or numbers does not show what people see. That goes for paints, blending, masks, booleans, corners, strokes, effects, text, and the demo. Take new images for the test concerned only, for example `bun run test tests/e2e/canvas/fill-modes-visual.spec.ts --update-snapshots`, look at them, and run it again without the flag.

## Display lists

- `packages/core/src/display-list` turns what Chromium laid out for an artboard (`parseCapturedSnapshot`, `displayListFromSnapshot`) into a list of fills, rings, shadows, text runs, images and clips that CanvasKit replays at any scale (`drawDisplayList`, in a worker through `DisplayListRenderer`, on a WebGL surface whose bitmap stays on the GPU, or on the CPU where WebGL is missing, lost, or too small for the picture: `render/gpu.ts`). Anything the list cannot draw as Chromium does goes in `unsupported`, and a list with any is not drawn: add a feature to the converter and the player together, and prove it with `bun tools/dev/preview-diff/src/cli.ts` (`packages/core/tests/display-list`).
- Bump `DISPLAY_LIST_VERSION` when the meaning of a stored list changes; lists are a cache keyed by what the artboard draws and are taken again.

## Figma API

`FigmaAPI` mimics Figma's Plugin API over the SceneGraph. `kalka eval`, the AI and MCP tools, and the app bind to it. Tests live under `packages/core/tests/figma-api/` and mirror the API surface.

- **Shape follows Figma.** Match `@figma/plugin-typings` at the version pinned in the root `package.json`. `packages/core/src/figma-api/compatibility.ts` type-checks the supported surface against `PluginAPI`; add every new member to `SupportedPluginAPI` there. Model unsupported members explicitly rather than approximating them: `UNSUPPORTED_PLUGIN_API` (`unsupported.ts`) names every `PluginAPI` member `FigmaAPI` lacks, with why, and `compatibility.ts` fails until an implemented member is removed from it; `use_figma` throws those reasons to scripts.
- **Behavior follows Figma.** Read what the Plugin API says about the member, then try it: run one script in Figma itself for whatever a script can see, such as positions, order, defaults, and errors, and write the answers into the test. Earlier answers are in `tests/fixtures/figma-oracles/`, and `tests/figma/` drives a live Figma.
- **One implementation per action.** What an editor command already does, from grouping to placing an instance, is called from `packages/core/src/editor/`, not written again here. A geometry helper that both need goes to scene-graph.
- Scripts expect sizes to be up to date after each edit. Every getter of a position or a size therefore calls `flushPendingLayout` first (`packages/core/src/figma-api/pending-layout.ts`, `packages/core/tests/figma-api/layout/reflow.test.ts`).
- `packages/core/src/figma-api/proxy.ts` is the node that scripts hold, and `packages/core/src/figma-api/properties/` its properties, one table per subject. `render-bounds.ts` answers `absoluteRenderBounds`, which only Figma defines that way.
- `packages/core/src/figma-api/index.ts` has to stay under the 600 lines that lint allows. Make room by moving a whole subject to a file of its own, as `components.ts` and `styles.ts` are.
