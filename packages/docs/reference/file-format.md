---
title: File Formats
description: The files Kalka opens and saves, and what a .fig file is made of.
---

# File Formats

| Format                                   | Opens                          | Saves | Exports |
| ---------------------------------------- | ------------------------------ | ----- | ------- |
| Kalka folder, or `.kalka` which zips one | Yes                            | Yes   | Yes     |
| `.fig`, from Figma                       | Yes                            | Yes   | Yes     |
| `.pen`, from Pencil                      | Yes                            | No    | No      |
| HTML and CSS, or a web address           | As layers                      | No    | Yes     |
| PNG, JPG, WebP, SVG, PDF, PowerPoint     | Images as fills, SVG as layers | No    | Yes     |
| React, Vue and Tailwind code, Storybook  | No                             | No    | Yes     |
| Astro or React project                   | No                             | No    | Yes     |
| Shopify or WordPress theme               | No                             | No    | Yes     |

The [Kalka folder](./kalka-folder) is the native format and has its own page. [Exporting](/programmable/cli/exporting) covers the rest of the last column. This page is about the other two that open as documents.

## Inside a `.fig`

A `.fig` is a ZIP archive:

| Entry           | What it is                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `canvas.fig`    | The document                                                                                        |
| `images/`       | Pictures, each named by the SHA-1 of its bytes. `videos/` works the same, in copies that carry them |
| `thumbnail.png` | The preview that file lists show                                                                    |
| `meta.json`     | The name of the file and the like                                                                   |
| `kalka/`        | What Kalka adds, such as the fonts of the document. Figma ignores it                                |

Files from before the archive are `canvas.fig` alone, and open too.

`canvas.fig` begins with the eight letters `fig-kiwi` and a version. Two blocks follow, each after its length, and all these numbers are 32 bits, little-endian. The first block is a schema, deflated. The second is the document, written according to that schema and compressed with Zstandard or deflate.

The schema is in [Kiwi](https://github.com/evanw/kiwi), a compact binary format. Because the file carries it, Kalka reads each file with the schema it came with, and can write back fields that it does not know. The document is a flat list of records, one for each layer, page, style or variable. A record names its parent and its place among the others, and holds only the fields that were set. Longer data, such as paths and glyphs, comes at the end, and records point at it by number.

## Opening

The records become a [scene graph](./scene-graph). The page you see comes first, and the others as they are needed. Most of the work goes into instances: a file says what an instance changes, not what it looks like, so each one is worked out from its component. [The .fig reader](/development/fig-reader) explains how.

## Saving

A document that came from a `.fig` is not written again from scratch. Kalka compares each layer you touched with what it was, puts the fields that differ in its record, and copies every other record as it was. What Kalka does not understand in the file therefore stays there.

A document with no `.fig` behind it, such as one made in Kalka, is written whole. The thumbnail shows the layer you chose, else a page named "Cover", else the first page. The desktop app compresses with Zstandard as Figma does, and the browser with deflate, which Figma reads as well.

What a `.fig` has no field for, such as HTML tags, classes, behaviours and shaders, goes in the records as plugin data. Kalka finds it there; in Figma it has no effect.

::: warning Keep the original
A design with many nested instances may look different once Figma opens the copy that Kalka saved. Use **Save As**, and look at the copy in Figma before it replaces your file. [Kalka and Figma files](./figma-compatibility) says what to look at.
:::

## The clipboard

Copying in Figma puts the same records on the clipboard, hidden in a piece of HTML. Kalka reads and writes that, so layers paste in both directions, with their components, styles and variables. Kalka also adds the text of the layers, for other apps.

## Pencil files

A `.pen` is JSON. Kalka reads its layers, components with their changes, variables and themes, and opens them as one page. It does not write the format: save the result as a Kalka folder or a `.fig`.
