---
title: Architecture
description: The parts Kalka is made of, what each one owns, and how a design gets from a file to the screen and back.
---

# Architecture

Kalka is a web app that draws designs as web pages. The desktop app is the same thing in Electron, with the file system, a browser to capture and print with, and a local server for agents.

```mermaid
flowchart LR
    Files["Kalka folder, .fig, .pen, HTML"] <--> Graph["Scene graph"]
    Graph --> Scene["Canvas: a page for each artboard"]
    Scene -- "boxes the browser laid out" --> Graph
    Editor["Editor: actions, selection, undo"] --> Graph
    People["Panels and gestures"] --> Editor
    Agents["Chat, MCP, CLI, scripts"] --> Tools["Tools"] --> Editor
    Graph --> Export["HTML, code, images, PDF"]
```

The scene graph is the document. Everything else reads it, changes it through its functions, and hears from it what changed. The canvas is one more reader, except that it also writes back where the browser put things.

## The packages

| Package              | What it owns                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `scene-graph`        | The document: layers, variables, instances, geometry, and the table between layers and CSS |
| `dom-css`            | Layers to HTML and CSS and back, for the canvas and for export                             |
| `core`               | The editor without a screen: actions, tools, file formats, fonts, lint, raster export      |
| `vue`                | The canvas, and components and composables without a look of their own                     |
| `engine`             | The heavy computing, in Rust, as WebAssembly                                               |
| `kiwi`, `fig`, `pen` | Figma's binary format, Figma files, Pencil files                                           |
| `design-jsx`, `emit` | The JSX agents and scripts write, and the code exports write                               |
| `cli`, `mcp`         | The command line, and the server for agents                                                |
| `src/`               | The app: panels, windows, settings, chat, collaboration                                    |
| `electron/`          | The desktop shell                                                                          |

Packages never import from the app, and take from each other only what is exported. `bun run check:arch` holds these borders.

## The canvas

Every top-level layer (an artboard) is drawn as its own page in a sandboxed iframe (`allow-same-origin`, no scripts, a CSP that keeps it off the network). `DomSceneProjector` in `packages/vue/src/canvas/dom-scene/` projects layers to HTML and CSS through `@kalka/dom-css`, patches the DOM when the graph changes, and the browser lays out and paints the result. Text is edited in place with ProseMirror.

Selection, hover, guides, handles and other editor feedback are drawn by an SVG overlay above the iframes (`packages/vue/src/canvas/svg-overlay/`).

Only artboards on screen or about to be have a live iframe. The projector holds each at a tier from where it lies against the view (`tiers.ts`), with margins that keep one on a boundary from flapping during a pan:

| Tier     | When                                                                                                              | Drawn by                                                                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| visible  | on screen                                                                                                         | a live iframe that paints                                                                                      |
| pictured | on screen, the view zoomed out to 25 % or less, where a snapshot of a mebibyte at most shows every pixel it draws | a snapshot; the artboard holding the selection or an edit stays visible                                        |
| near     | within a screen of it                                                                                             | a live iframe that does not paint, so it shows at once                                                         |
| far      | within three screens                                                                                              | a snapshot taken at the zoom, up to a mebibyte each and 32 MiB together; the iframe and its document are freed |
| dormant  | farther, or never approached                                                                                      | a placeholder of its fill                                                                                      |

Iframes wake and go to sleep once the view rests, a few a frame; snapshots are taken while the canvas idles, by drawing the artboard's projection as an SVG `foreignObject` image with its fonts embedded, which costs a few milliseconds on a recent Mac. While an iframe loads, the stand-in stays until its document is built with its fonts. Layout of an artboard without a live document goes to the offscreen engine: an edit lays it out at once, and one never laid out since the page opened is laid out while the canvas idles. A feature that reads or edits an artboard's DOM wakes it with `retain`, `whenLive` or `withLiveArtboard`; the text editor does, and `get_computed_styles` through `drawLayerWithEngines`. Exports, thumbnails, hit testing, the overlay and agent previews read the graph, not the iframes.

## Layout

The browser is the only layout engine; Core computes no layout itself. `computeLayout` and `computeAllLayouts` from `@kalka/core/layout` hand a layer to the engines installed with `installLayoutEngine`, latest first: an engine that does not draw the layer leaves it to the one installed before. Each engine projects artboards to the HTML and CSS the canvas builds (`artboardMarkup` from `@kalka/dom-css/export`), lets a browser lay them out, and writes every box back into the layers' `x`, `y`, `width` and `height` with the canvas's own `measureLayerBoxes` and `applyMeasuredLayout`; the fields become a cache of what the browser computed. Without an engine that draws a layer, nothing is laid out again and layers keep the geometry they have.

| Where                                                                                                       | Engine                                                                                   | Browser                                                                             |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| App, current page                                                                                           | `DomLayoutEngine` (`packages/vue/src/canvas/dom-scene/layout.ts`)                        | the canvas's own artboard iframes                                                   |
| App, everything else: other pages, export copies, previews, artboards that sleep or whose iframe is loading | `BrowserLayoutEngine` with `createDocumentLayout` (`src/app/editor/layout/offscreen.ts`) | hidden blank iframes of the editor's page, written and measured synchronously       |
| CLI, `@kalka/cli/layout`                                                                                    | `BrowserLayoutEngine` with `scriptLayoutPage` (`packages/cli/src/render/layout.ts`)      | the render host, an Electron process with no window (`electron/src/render-host.ts`) |
| Unit tests                                                                                                  | the same, through one host per test process (`tests/helpers/layout/browser.ts`)          | the render host                                                                     |

`BrowserLayoutEngine` (`packages/core/src/layout/browser.ts`) lays out whole artboards, hidden ones as if shown, sends them in batches and lays one out again only once an edit or a preview touched it. For the CLI, layout is synchronous and the host is another process, so the main thread blocks on a worker thread that talks to the host (`packages/cli/src/render/host/session.ts`). The MCP stdio bridge computes no layout: it relays tool calls to the app.

### Without a browser

The CLI installed from npm has no browser: Electron is about 300 MB unpacked and Playwright's Chromium about 340 MB (190 MB for its headless shell), against a CLI of a few megabytes, so neither is a dependency. Commands that lay out (`export`, `eval`, `convert`, `lint`, `tool`) call `useBrowserLayout()`, which uses the render host when the desktop app is built beside the CLI and otherwise says once, on stderr, that layers keep their saved layout. A document then keeps the geometry its file stores, which for a `.fig` is Figma's own layout; edits that move layers inside auto layout are not reflowed until the document is opened where a browser lays it out. `KALKA_LAYOUT=stored` asks for this behaviour with the host present. The read-only commands (`tree`, `node`, `query`, `info`) never start the host and read the stored geometry.

### Cost

Measured on an Apple M-series laptop: the host starts with the first layout in about 230 ms; a layout request for a small artboard then takes 0.2 ms at the median (0.4 ms at the 95th percentile), and an artboard of 421 layers 5 ms. The quick unit suite (`bun tools/dev/unit-tests/src/run.ts all`), one process and so one host, took 84 s with Yoga and takes 85 s with the browser; the CLI's group, which starts the CLI in processes of its own, is most of either. On Linux CI every unit shard installs Electron and runs under `xvfb-run`. With `--isolate`, each test file gets a host of its own, closed with it.

### What the browser does not do as Figma does

Yoga also carried heuristics that kept geometry a `.fig` saved where its own layout disagreed; the browser lays the page out as the canvas draws it instead. Text is measured with the fonts the browser has, so an imported label can differ from Figma's box by up to a few pixels, and text the browser sizes differently is shaped again when the file is saved. Boxes come back in sixty-fourths of a pixel. A fixed-size text box stretched across a hugging parent does not count towards the hug, a hugging child of a grid stretches across its cell, empty text has no height, and padding larger than a fixed box grows it. Tests that record Figma's behaviour for these are marked `test.failing` until the projected CSS matches it.

## What Skia still draws

CanvasKit (Skia WASM) no longer draws the canvas. It renders raster exports where the browser cannot, thumbnails, boolean geometry and vector conversion. On desktop, PNG and JPG exports and the thumbnail saved in `.fig` files are captured from the browser instead (`render_html_image`), and PDF exports printed by it (`render_html_pdf`), so they match the canvas.

## HTML model

Layers carry what the exported page needs: an HTML tag and class names (`htmlTag`, `htmlClasses`), document classes holding shared styles (`cssClasses` on the root), and breakpoint artboards that share their primary's layers (`responsiveSource`), exported as `@media` rules. The projection, the class model and the breakpoint cascade live in `@kalka/scene-graph` and `@kalka/dom-css`.

## The document

Layers sit in one map by id, each with the ids of its parent and children. All changes go through the graph's functions, which tell listeners at once: the canvas redraws, instances follow their component, collaboration sends the change on. An index of the boxes on each page answers what is under the pointer without walking the tree. [Scene Graph](/reference/scene-graph) is the guide to it.

The native file is a folder of HTML, CSS and JSON, described in [Kalka Folder Format](/reference/kalka-folder). `.fig` files have their own reader, in [The .fig Reader](./fig-reader), and [File Formats](/reference/file-format) covers what is inside.

## Undo

An action records two functions, one that does it again and one that takes it back. The second puts back the fields as they were, rather than computing a contrary change. Those of one gesture, one command or one tool call are kept as a single step. `UndoManager` is in the scene graph package, and Core's editor holds one for each document.

## Tools

An agent changes a design with tools, and there is one definition of each, in `packages/core/src/tools`. It says what the tool is for, what it takes, and does the work through the editor. The chat, the MCP server and `kalka tool` only translate it for whoever calls.

Agents mostly work in HTML: `write_html` turns markup into layers, `get_html` and `get_computed_styles` read them back, `update_styles`, `update_css_class` and `add_breakpoint` change them, and `get_screenshot` shows the result. The instructions every client gets on connecting are in `packages/mcp/src/server/identity.ts`.

The local server runs inside the desktop app. Agents and the command line reach it by a socket file or by port 7600, and it passes their calls to the open document. [MCP Server](/programmable/mcp-server) covers access and safety.

## Collaboration

Two people in a file are connected directly, by WebRTC. Public MQTT brokers only introduce them. The document is mirrored in a [Yjs](https://yjs.dev) document, which settles changes made at the same time, and kept in the browser's storage so that a reload loses nothing. Cursors and selections travel beside it and are not saved. A server of your own can take the place of the direct connection: see [Collaboration](/programmable/collaboration).

## Clipboard

A copy carries Kalka's own layers, the same layers as Figma writes them, and their text. A paste takes the richest of these it finds. Reading Figma's half uses the `.fig` reader, so a pasted component arrives like one from a file.

## Working components

A component can say that it is a switch, a menu or a text field. Preview then runs it as the real control, and code export writes it as one. See [Behaviours and Preview](./behaviours-and-preview).
