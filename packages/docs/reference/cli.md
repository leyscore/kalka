---
title: CLI Reference
description: Every command of the kalka command line, with its options.
---

# CLI Reference

Install the command line with `npm install -g @kalka-design/cli`, or run it once with `npx @kalka-design/cli`. Node.js 20 or later is all it needs.

A `file` is a `.fig` or `.kalka` file, or a [Kalka folder](./kalka-folder). Leave it out and the command works on the document open in the desktop app, where `--document-id` and `--page-id` pick another one. The guides show the commands at work: [inspecting](../programmable/cli/inspecting), [exporting](../programmable/cli/exporting), [comparing](../programmable/cli/comparing), [scripting](../programmable/cli/scripting) and [controlling the app](../programmable/cli/app-control).

Each `--json` prints data for a script to read in place of the report.

## analyze colors

Analyze color palette usage.

```sh
kalka analyze colors [file] [options]
```

| Option | What it does |
| --- | --- |
| `--limit` | Max colors to show (default: 30) |
| `--threshold` | Distance threshold for clustering similar colors (0–50) (default: 15) |
| `--similar` | Show similar color clusters |
| `--json` | Output as JSON |

## analyze typography

Analyze typography usage.

```sh
kalka analyze typography [file] [options]
```

| Option | What it does |
| --- | --- |
| `--group-by` | Group by: family, size, weight (default: show all styles) |
| `--limit` | Max styles to show (default: 30) |
| `--json` | Output as JSON |

## analyze spacing

Analyze spacing values (gap, padding).

```sh
kalka analyze spacing [file] [options]
```

| Option | What it does |
| --- | --- |
| `--grid` | Base grid size to check against (default: 8) |
| `--json` | Output as JSON |

## analyze clusters

Find repeated design patterns (potential components).

```sh
kalka analyze clusters [file] [options]
```

| Option | What it does |
| --- | --- |
| `--limit` | Max clusters to show (default: 20) |
| `--min-size` | Min node size in px (default: 30) |
| `--min-count` | Min instances to form cluster (default: 2) |
| `--json` | Output as JSON |

## analyze overlaps

Detect visual overlaps and layout overflows.

```sh
kalka analyze overlaps [file] [options]
```

| Option | What it does |
| --- | --- |
| `--scope` | Which pairs to inspect: all, same-parent, cross-parent, top-level, inside-parent (default: all) |
| `--category` | Comma-separated categories: sibling-overlap, parent-overflow, overlay |
| `--severity` | Minimum severity to include: critical, major, minor, info (default: info) |
| `--min-area` | Minimum overlap area in square pixels |
| `--min-ratio` | Minimum overlap ratio relative to the smaller node, 0.0–1.0 |
| `--include-hidden` | Include hidden nodes in the analysis |
| `--include-locked` | Include locked nodes in the analysis |
| `--include-absolute` | Include absolutely-positioned nodes in the analysis |
| `--page` | Limit analysis to nodes on the named page |
| `--type` | Comma-separated node types to analyze, e.g. FRAME,TEXT |
| `--limit` | Maximum overlap findings to show (default: 100) |
| `--json` | Output as JSON |

## convert

Convert a document to another writable format.

```sh
kalka convert <file> [options]
```

| Option | What it does |
| --- | --- |
| `file` | Required. Input document file path, or a Kalka folder |
| `--output`, `-o` | Output file path (default: &lt;name>.&lt;format>) |
| `--format`, `-f` | Output format: fig, kalka, or folder for a Kalka folder (default: fig) |

## diff create

Property diff between two node trees as a unified patch.

```sh
kalka diff create [file] --from <…> --to <…> [options]
```

| Option | What it does |
| --- | --- |
| `--from` | Required. Source node ID |
| `--to` | Required. Target node ID |
| `--json` | Output as JSON |
| `--depth` | Max tree depth (default: 10) |

## diff jsx

Show what differs between two layers, written as design JSX.

```sh
kalka diff jsx [file] --from <…> --to <…> [options]
```

| Option | What it does |
| --- | --- |
| `--from` | Required. Source node ID |
| `--to` | Required. Target node ID |
| `--json` | Output as JSON |

## diff show

Preview the patch that setting JSX attributes on a node would produce.

```sh
kalka diff show <id> [file] --attributes <…> [options]
```

| Option | What it does |
| --- | --- |
| `id` | Required. Node ID |
| `--attributes` | Required. JSX attributes to set, e.g. 'w={200} bg="#FF0000"' |
| `--json` | Output as JSON |

## diff apply

Apply a patch from diff create or diff show.

```sh
kalka diff apply <patch> [file] [options]
```

| Option | What it does |
| --- | --- |
| `patch` | Required. Patch file path, or - for stdin |
| `--dry-run` | Validate and list changes without applying |
| `--force` | Apply even when current values differ from the patch |
| `--write`, `-w` | Write changes back to the input file or Kalka folder |
| `--output`, `-o` | Write to a different file: .fig, .kalka, or a folder for a Kalka folder |
| `--json` | Output as JSON |

## diff visual

Pixel diff between two rendered nodes, written as a PNG.

```sh
kalka diff visual [file] --from <…> --to <…> --output <…> [options]
```

| Option | What it does |
| --- | --- |
| `--from` | Required. Source node ID |
| `--to` | Required. Target node ID |
| `--json` | Output as JSON |
| `--output`, `-o` | Required. Diff PNG path |
| `--scale` | Render scale before the max-edge limit (default: 1) |
| `--max-edge` | Maximum image width or height (default: 1280) |
| `--threshold` | Color tolerance 0–1; smaller is stricter (default: 0.1) |

## diff files

Structural diff of two documents, page by page.

```sh
kalka diff files <before> <after> [options]
```

| Option | What it does |
| --- | --- |
| `before` | Required. Original document path |
| `after` | Required. Changed document path |
| `--page` | Compare only the page with this name |
| `--depth` | Max tree depth below each page (default: unlimited) |
| `--json` | Output as JSON |

## documents list

List open documents (tabs) in the running app.

```sh
kalka documents list [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## documents open

Open a .fig or .pen file in a new tab of the running app.

```sh
kalka documents open <file> [options]
```

| Option | What it does |
| --- | --- |
| `file` | Required. Design file to open |
| `--json` | Output as JSON |

## documents new

Create an empty document in a new tab of the running app.

```sh
kalka documents new [options]
```

| Option | What it does |
| --- | --- |
| `--path` | Save the new document to this .fig path |
| `--json` | Output as JSON |

## documents save

Save a document open in the running app.

```sh
kalka documents save [options]
```

| Option | What it does |
| --- | --- |
| `--path` | Save to this .fig path instead of the current one |
| `--json` | Output as JSON |

## documents close

Close a document tab; with unsaved changes, pass --save or --discard (it never prompts in the app).

```sh
kalka documents close [options]
```

| Option | What it does |
| --- | --- |
| `--save` | Save unsaved changes first |
| `--discard` | Close without saving, losing unsaved changes |
| `--path` | With --save: .fig path for a document never saved |
| `--json` | Output as JSON |

## documents activate

Bring a document tab to the front, optionally on a given page.

```sh
kalka documents activate <id> [options]
```

| Option | What it does |
| --- | --- |
| `id` | Required. Document ID from `documents list` |
| `--json` | Output as JSON |

## eval

Execute JavaScript with Figma plugin API.

```sh
kalka eval [file] [options]
```

| Option | What it does |
| --- | --- |
| `--code`, `-c` | JavaScript code to execute |
| `--stdin` | Read code from stdin |
| `--write`, `-w` | Write changes back to the input file or Kalka folder |
| `--output`, `-o` | Write to a different file: .fig, .kalka, or a folder for a Kalka folder |
| `--json` | Output as JSON |
| `--quiet`, `-q` | Suppress output |

## export

Export a document to fig, png, jpg, webp, svg, pdf, pptx, jsx, tailwind-jsx, html, astro, react, shopify, wordpress, or storybook.

```sh
kalka export [file] [options]
```

| Option | What it does |
| --- | --- |
| `file` | Document file path (omit to connect to running app); for storybook, several files or a quoted glob |
| `--output`, `-o` | Output file path (default: &lt;name>.&lt;format>); for astro, react, shopify and wordpress, a directory or a .zip (default: &lt;name>-&lt;format>); for storybook, a directory (default: &lt;name>-stories) |
| `--format`, `-f` | Export format: fig, png, jpg, webp, svg, pdf, pptx, jsx, tailwind-jsx, html, astro, react, shopify, wordpress, storybook (default: png) |
| `--scale`, `-s` | Export scale (default: 1) |
| `--quality`, `-q` | Quality 0-100 for JPG/WEBP (default: 90) |
| `--page` | Export a specific page by name (FIG, PPTX, Astro, React, Shopify, WordPress, and Storybook default to the whole document) |
| `--node` | Export a specific node by ID (cannot be combined with --page) |
| `--style` | JSX style: kalka or tailwind (default: kalka) |
| `--html` | HTML output mode: fragment or standalone (default: fragment) |
| `--css` | HTML CSS output: inline or tailwind (default: inline) |
| `--assets` | HTML assets: external writes images, and the CSS of a standalone page, as files in &lt;name>.assets/; inline writes one file with images embedded (default: external) |
| `--fonts` | HTML, Astro, React, Shopify, WordPress and Storybook font files: assets or none (default: none for HTML, assets for the others) |
| `--reset` | HTML base styles: inline, file (reset.css), or none (default: inline) |
| `--no-pretty` | Indent HTML and CSS; --no-pretty writes them compact (default: true) |
| `--framework` | Storybook framework: react, vue, or html (default: react) |
| `--no-design-images` | Storybook: render each variant to PNG for the Design panel (default: true) |
| `--overwrite` | Astro, React, Shopify and WordPress: write into a directory that already has files |
| `--watch` | Storybook: re-export whenever the document changes |
| `--beside` | Storybook: write each document's stories into the document's own folder |
| `--rules` | Storybook: rules file for which stories each component gets and its title (default: kalka.stories.json when present) |
| `--font-policy` | Raster/PDF font policy: warn, strict, or allow (default: warn) |
| `--thumbnail` | Export page thumbnail instead of full render |
| `--width` | Thumbnail width (default: 1920) |
| `--height` | Thumbnail height (default: 1080) |

## find

Find nodes by name or type.

```sh
kalka find [file] [options]
```

| Option | What it does |
| --- | --- |
| `--name` | Node name (partial match, case-insensitive) |
| `--type` | Node type: FRAME, TEXT, RECTANGLE, INSTANCE, etc. |
| `--page` | Page name (default: all pages) |
| `--limit` | Max results (default: 100) |
| `--json` | Output as JSON |

## fonts

Report fonts used by a document.

```sh
kalka fonts [file] [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## formats

List supported document and export formats.

```sh
kalka formats [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## import

Import HTML/CSS/Tailwind into a Kalka document.

```sh
kalka import <file> [options]
```

| Option | What it does |
| --- | --- |
| `file` | Required. Input HTML file path |
| `--output`, `-o` | Output file path (default: &lt;name>.&lt;format>) |
| `--format`, `-f` | Output format: fig or json (default: fig) |
| `--css` | CSS file to apply before conversion |
| `--cssText` | Inline CSS text to apply before conversion |
| `--tailwind` | Tailwind utility candidates to compile and apply |
| `--tailwindFile` | File containing Tailwind utility candidates |
| `--pageName` | Scene graph page name (default: DOM/CSS) |
| `--json` | Print a machine-readable summary to stdout |

## info

Show document info (pages, node counts, fonts).

```sh
kalka info [file] [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## libraries list

List component libraries in a filesystem catalog.

```sh
kalka libraries list --root <…> [options]
```

| Option | What it does |
| --- | --- |
| `--root` | Required. Library catalog directory |
| `--json` | Output as JSON |

## libraries publish

Publish a document as a component library revision.

```sh
kalka libraries publish <file> --root <…> --id <…> --name <…> [options]
```

| Option | What it does |
| --- | --- |
| `file` | Required. Source .fig file |
| `--root` | Required. Library catalog directory |
| `--id` | Required. Stable library ID |
| `--name` | Required. Library name |
| `--description` | Revision description |
| `--previous` | Expected previous revision ID |
| `--json` | Output as JSON |

## lint

Lint design documents for consistency, structure, and accessibility issues.

```sh
kalka lint <file> [options]
```

| Option | What it does |
| --- | --- |
| `file` | Required. Design document to lint (.fig, .pen) |
| `--preset` | Preset: recommended, strict, accessibility (default: recommended) |
| `--rule` | Run specific rule(s) only (repeatable) |
| `--fix` | Apply safe fixes (bind matching color variables, round to whole pixels) |
| `--output`, `-o` | Where --fix writes the fixed document (.fig) |
| `--json` | Output as JSON |
| `--list-rules` | List rules and exit |

## node

Show detailed node properties by ID.

```sh
kalka node [file] --id <…> [options]
```

| Option | What it does |
| --- | --- |
| `--id` | Required. Node ID |
| `--json` | Output as JSON |

## pages

List pages in a document.

```sh
kalka pages [file] [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## query

Query nodes using XPath selectors.

```sh
kalka query [file] <selector> [options]
```

| Option | What it does |
| --- | --- |
| `selector` | Required. XPath selector (e.g., //FRAME[@width &lt; 300], //TEXT[contains(@name, "Label")]) |
| `--page` | Page name (default: all pages) |
| `--limit` | Max results (default: 1000) |
| `--json` | Output as JSON |

## redo

Redo the last change made through automation in a document open in the running app.

```sh
kalka redo [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## selection

Get current selection from the running app.

```sh
kalka selection [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## settings list

List every setting you can change, with its value and accepted values.

```sh
kalka settings list [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## settings get

Show editor settings, or one setting by dotted key.

```sh
kalka settings get [key] [options]
```

| Option | What it does |
| --- | --- |
| `key` | Dotted key, e.g. appearance.theme |
| `--json` | Output as JSON |

## settings set

Change one editor setting by dotted key.

```sh
kalka settings set <key> <value> [options]
```

| Option | What it does |
| --- | --- |
| `key` | Required. Dotted key, e.g. editing.snapping.pixelGrid |
| `value` | Required. New value, e.g. false, 100, or light |
| `--json` | Output as JSON |

## tokens

Print design variables as a stylesheet of CSS custom properties or a Tailwind v4 theme, or write them as W3C design token files.

```sh
kalka tokens [file] [options]
```

| Option | What it does |
| --- | --- |
| `--collection` | Filter by collection name |
| `--type` | Filter by type: COLOR, FLOAT, STRING, BOOLEAN |
| `--json` | Output as JSON |
| `--format` | css (:root and mode scopes), tailwind (@theme, mode scopes and variants), or dtcg (W3C design token files: one per collection mode, styles, and a resolver; needs --out) (default: css) |
| `--out`, `-o` | Folder to write dtcg token files into |

## tool list

List the tools available to `tool call`.

```sh
kalka tool list [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## tool describe

Show a tool's description and JSON Schema for its arguments.

```sh
kalka tool describe <name> [options]
```

| Option | What it does |
| --- | --- |
| `name` | Required. Tool name |
| `--json` | Output as JSON |

## tool call

Run one tool against the running app, or headlessly against a document file.

```sh
kalka tool call <name> [file] [options]
```

| Option | What it does |
| --- | --- |
| `name` | Required. Tool name from `tool list` |
| `--args` | Tool arguments as a JSON object |
| `--args-file` | Read tool arguments from a JSON file, or - for stdin |
| `--write`, `-w` | Write changes back to the input file or Kalka folder |
| `--output`, `-o` | Write to a different file: .fig, .kalka, or a folder for a Kalka folder |
| `--json` | Output as JSON |

## tree

Print the node tree.

```sh
kalka tree [file] [options]
```

| Option | What it does |
| --- | --- |
| `--page` | Page name (default: first page) |
| `--depth` | Max depth (default: unlimited) |
| `--json` | Output as JSON |

## undo

Undo the last change made through automation in a document open in the running app.

```sh
kalka undo [options]
```

| Option | What it does |
| --- | --- |
| `--json` | Output as JSON |

## variables

List design variables and collections.

```sh
kalka variables [file] [options]
```

| Option | What it does |
| --- | --- |
| `--collection` | Filter by collection name |
| `--type` | Filter by type: COLOR, FLOAT, STRING, BOOLEAN |
| `--json` | Output as JSON |
