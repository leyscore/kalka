---
title: Kalka Folder Format
description: Specification of the Kalka folder, the plain HTML, CSS and JSON files a Kalka document is saved as, and of the .kalka file that zips it.
---

# Kalka Folder Format

A Kalka document can be saved as a folder of plain files: one HTML page per page, a shared stylesheet, the variables as W3C design tokens, and a small `project.json` tying them together. A page opens in any browser as it is, a person or an agent can edit it with any editor, and Git diffs it line by line. A `.kalka` file is the same folder in a ZIP archive.

This page is the contract between Kalka and anything else that reads or writes the folder: scripts, agents, CI jobs, other tools. The reader and writer live in `packages/core/src/io/formats/kalka`; when this page and the code disagree, the code wins and this page is the bug.

## Layout

```
my-design/
├── project.json                 required: identifies the folder, lists the pages
├── pages/
│   ├── home.html                one HTML page per document page
│   └── pricing.html
├── styles.css                   shared classes and the base rules every page links
├── design-system/
│   ├── tokens.json              variables as W3C design tokens (DTCG)
│   └── tokens.css               the same variables as CSS custom properties
├── assets/images/               images, named by their hash
├── fonts/                       fonts the document carries, with their licences
│   ├── fonts.json
│   ├── fonts.css
│   └── <family>/…
└── instructions/                what agents should know (desktop app only)
```

Only `project.json` is required. Paths inside the folder always use `/`. Hidden files and folders (`.git`, `.kalka-save`, …) are never part of the document.

| Path                        | Written by Kalka            | Read by Kalka     | Edit by hand                            |
| --------------------------- | --------------------------- | ----------------- | --------------------------------------- |
| `project.json`              | always                      | always            | yes, carefully: ids tie it to the pages |
| `pages/*.html`              | always                      | always            | yes                                     |
| `styles.css`                | always                      | class rules       | yes                                     |
| `design-system/tokens.json` | always                      | always            | yes                                     |
| `design-system/tokens.css`  | always                      | no, it is derived | no, it is rewritten                     |
| `assets/images/*`           | always                      | always            | add files referenced by a page          |
| `fonts/**`                  | when the document has fonts | always            | yes                                     |
| `instructions/**`           | once, on the first save     | by the agents     | yes, it is yours                        |

## `project.json`

```json
{
  "format": "kalka",
  "version": 1,
  "root": { "id": "1250460284:1" },
  "pages": [
    {
      "id": "1250460284:2",
      "name": "Home",
      "file": "pages/home.html",
      "artboards": [{ "id": "1250460284:6", "x": 0, "y": 0 }]
    }
  ],
  "settings": {
    "colorSpace": "srgb",
    "activeModes": { "1250460284:3": "1250460284:4" }
  },
  "variables": [
    {
      "id": "1250460284:3",
      "name": "Colors",
      "defaultMode": "1250460284:4",
      "modes": [{ "id": "1250460284:4", "name": "Light" }],
      "variables": [{ "id": "1250460284:5", "name": "brand/primary" }]
    }
  ]
}
```

| Field         | Meaning                                                                                                                                                                                                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`      | Always `"kalka"`. It tells a Kalka folder from any other `project.json`.                                                                                                                                                                                                                                                                          |
| `version`     | The format's version, an integer. This page describes `1`. Kalka refuses a folder with a higher version.                                                                                                                                                                                                                                          |
| `root.id`     | The document's id. `root.props` holds document fields CSS cannot (see [Props](#props)).                                                                                                                                                                                                                                                           |
| `pages[]`     | The pages in order. `id` and `name` are the page's, `file` its HTML relative to the folder. `internal: true` marks a page the layer list hides (one holding remote components, for instance). `artboards` gives where each top-level layer of the page sits on the canvas, by id; HTML has no place for it. `props` holds page fields CSS cannot. |
| `settings`    | `colorSpace` (`srgb` or `display-p3`), `activeModes` (the mode each variable collection shows, by collection id), `libraries` (enabled libraries, as props), `interVersion` (`"3.19"` for documents from Figma, absent means Inter 4), `thumbnail` (the layer the file's thumbnail shows). All optional.                                          |
| `variables[]` | Each collection's identity: its id, name, modes, default mode, an optional `modeAttribute`, and its variables' ids and names. `tokens.json` holds the values by name; this ties each name to the id layers bind to, and `props` keeps what DTCG has no place for.                                                                                 |

A page file in `pages/` that `project.json` does not list still opens, as a new page named after its file, so adding a page can be as simple as adding an HTML file.

## Pages

Each page is a complete HTML document. Kalka writes it like this:

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Home</title>
    <link rel="stylesheet" href="../design-system/tokens.css" />
    <link rel="stylesheet" href="../styles.css" />
  </head>
  <body data-kalka-page="1250460284:2">
    <div
      data-kalka-id="1250460284:6"
      data-kalka-name="Card"
      style="width: 320px; height: 200px; background-color: #FFFFFF; border-radius: 16px; display: flex; flex-direction: column; gap: 12px; padding: 24px"
    >
      <span
        data-kalka-id="1250460284:7"
        data-kalka-name="Title"
        style="width: 200px; height: 30px; color: #000000; font-family: Inter; font-size: 24px"
        >Hello</span
      >
    </div>
  </body>
</html>
```

- Each element of `<body>` is a top-level layer of the page (an artboard), and each element inside it a layer, in the same order and nesting as the layer list.
- A layer's own style is inline, in its `style` attribute. Shared classes are in its `class` attribute and defined in `styles.css`.
- When the document carries fonts, a `<link rel="stylesheet" href="../fonts/fonts.css">` comes first, so the page opens in a browser with them.
- One element per line, indented by two spaces per level. A text layer and its runs, and an SVG drawing, stay on one line, since whitespace inside them is content.

### Layer attributes

| Attribute             | Meaning                                                                                                                                                                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data-kalka-id`       | The layer's id. Keep it: comments, instances, variables and Git history refer to layers by id. An element without one is a new layer.                                                                                                                                        |
| `data-kalka-name`     | The name shown in the layer list. Without it, a text layer is named after its text and another layer after its `id`, its first class or its tag.                                                                                                                             |
| `data-kalka-type`     | The layer type, lowercase with `-` (`frame`, `rectangle`, `ellipse`, `text`, `vector`, `instance`, `component`, `component-set`, …), written only when the tag does not imply it. A `span` is a text layer, an `svg` a vector, a `section` a section, anything else a frame. |
| `data-kalka-locked`   | The layer is locked.                                                                                                                                                                                                                                                         |
| `data-kalka-internal` | The layer is internal, hidden from the layer list.                                                                                                                                                                                                                           |
| `hidden`              | The layer is hidden. `styles.css` makes `[hidden]` `display: none`.                                                                                                                                                                                                          |
| `data-kalka-style-id` | On a shared style's definition: the id layers that use the style refer to.                                                                                                                                                                                                   |
| `data-kalka-props`    | Fields CSS cannot hold, as JSON (see [Props](#props)). They win over what the CSS says.                                                                                                                                                                                      |
| `data-kalka-page`     | On `<body>`: the page's id.                                                                                                                                                                                                                                                  |

A layer drawn as one SVG cannot hold child elements, so its child layers follow it in an inert `<template data-kalka-children-of="<layer id>">`.

Every other attribute (`class`, `href`, `src`, `alt`, `aria-*`, your own `data-*`) is kept as it is.

### Elements written by hand

Kalka reads hand-written HTML as layers, so an agent or a person can write a page without any `data-kalka-*` attribute:

- An element holding only text and inline tags (`span`, `strong`, `em`, `a`, `code`, …) whose tag is a text tag (`p`, `span`, `h1`–`h6`, `label`, `a`, `button`, …) becomes a text layer, its inline tags its style runs.
- Any other element becomes a frame, its children read the same way.
- CSS from the `style` attribute and from `styles.css` classes sets the layer's fields: size, position, auto layout (flexbox and grid), fills, borders, radii, shadows, blur, opacity, text style. What has no field stays in the layer's CSS and is written back.
- On the next save, each new layer gets a `data-kalka-id` and a `data-kalka-name`.

### What Kalka keeps without editing

Some markup is not a layer. Kalka keeps it as written and writes it back in its place, after the layer it followed:

- In `<head>`: everything beyond what Kalka writes itself (the `charset` meta, the title and its own stylesheets), such as a viewport meta, a favicon link or a script.
- In `<body>` and inside layers: `script`, `style`, `link`, `meta`, `noscript`, `base`, `br`, comments, custom elements (any tag with a `-`, with their content), templates Kalka did not write, and SVG drawn by hand.

Kept markup does not show on the canvas.

### Props

`data-kalka-props` (and `props` in `project.json`) holds the fields of a layer that its HTML and CSS cannot express, such as variable bindings, component properties, prototype interactions, or a colour more precise than CSS keeps. Kalka writes the smallest set it needs: it reads its own HTML back and keeps only the fields that differ.

Values are JSON with keys sorted. Values JSON cannot hold are objects with a single marker key: `{"$bytes": "<base64>"}`, `{"$map": [[key, value], …]}`, `{"$set": [value, …]}`, `{"$number": "NaN" | "Infinity" | "-Infinity" | "-0"}`, `{"$undefined": true}`. A field name starting with `$` gains one more `$`. Unknown fields are ignored on reading.

Props are Kalka's own bookkeeping: edit the HTML and CSS rather than them. Removing `data-kalka-props` from an element keeps the layer, with what its CSS says.

## `styles.css`

The stylesheet every page links. It starts with rules Kalka owns (`[hidden]`, a reset for elements written as headings, lists or buttons, the keyframes of the Prototype animations), then one rule per document class, in the document's order:

```css
.card {
  padding: 24px;
  border-radius: 16px;
}
```

Classes are single-class selectors (`.name { … }`). A rule added or changed by hand becomes the class its declarations describe. Other rules (element or compound selectors, media queries) are not read: they stay only as long as a save keeps `styles.css` as it is, which it does while the document's classes do not change.

## Design tokens

`design-system/tokens.json` holds the variables in the [W3C Design Tokens format](https://www.designtokens.org/) (DTCG): one token set per collection and mode, named `Collection/Mode`, each variable a token at its name's path (`brand/primary` is `brand.primary`). The file also carries the Tokens Studio envelope (`$themes`, `$metadata.tokenSetOrder`), so Tokens Studio opens it as it is. Each set's `$extensions["design.kalka"]` names its collection and mode.

A plain DTCG file written by hand, without the envelope, is accepted too.

`design-system/tokens.css` is the same variables as CSS custom properties (`--color-brand-primary`), with each mode's values. It is derived from the tokens on every save; edit `tokens.json` instead.

## Images and fonts

An image is saved once in `assets/images/`, named by its content hash with its format's extension, and pages refer to it by a path relative to the page (`../assets/images/<hash>.png`). Since the name is the content, two saves of the same image write the same file.

Fonts the document carries live in `fonts/`, one folder per family with its files and its licence as `LICENSE.txt`, listed in `fonts/fonts.json`. `fonts/fonts.css` has an `@font-face` rule per file for any page or site that uses the folder as it is.

## Instructions

On the desktop app, the first save adds an `instructions/` folder: `summary.md` and `rules.md`, which agents read at the start of every conversation, `skills/` (read when asked for with `/name`) and `documents/` (read when cited with `@name`). Kalka never rewrites it. `instructions/project.md` is a copy of the project's memory (brief, rules, decisions) written for Git and for agents that read the folder; the memory itself is in the document, so the copy is never read back.

## Saving

Saving is built for a folder kept in Git:

- **Deterministic.** Saving an unchanged document writes the same bytes: files are sorted, JSON keys are stable, images and fonts are named by content.
- **Only what changed.** A page whose layers did not change keeps its file byte for byte, including the formatting, comments and markup written by hand; `styles.css`, the tokens and `project.json` are kept the same way. A file already as saved is not written again, so `git status` shows only the save's own changes.
- **Never half saved.** The desktop app writes every changed file to a hidden `.kalka-save` folder first, then moves them into place. A crash before the move leaves the last save as it was; a crash during it is finished the next time the folder opens.
- **Kalka's folders.** `pages/`, `assets/images/` and `fonts/` belong to the document: a file Kalka no longer writes there is removed. Every other file in the folder (a README, a `package.json`, `.github/`) is left alone.

Kalka saves as a folder only into an empty folder or one that is already a Kalka folder (hidden files such as `.git` do not count).

## The `.kalka` file

A `.kalka` file is the folder in a ZIP archive, with the same paths. An archive made by zipping the folder itself, with the folder as its single top-level directory, opens too. Kalka writes entries with a fixed date, so zipping the same folder twice gives the same bytes.

## Reading and writing from code

```ts
import {
  keepUnchangedKalkaFiles,
  readKalkaFolder,
  writeKalkaFolder
} from '@kalka/core/io/formats/kalka'

const graph = readKalkaFolder(files) // Map<path, Uint8Array>
const written = await writeKalkaFolder(graph) // { path, content }[]
const toSave = keepUnchangedKalkaFiles(graph, written, files)
```

From the command line, `kalka convert design.fig -f folder -o my-design` makes a folder, and every `kalka` command that reads a document accepts a folder. See the [CLI reference](./cli.md).

## Versioning

`version` changes only when an older Kalka would misread a newer folder. Additions an older Kalka can ignore (a new optional field, a new prop) keep the version. Kalka reads every earlier version.
