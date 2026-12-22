---
title: Tech Stack
description: What Kalka is built with, and why.
---

# Tech Stack

| For                                | We use                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| Drawing and layout                 | The browser itself: an isolated frame for each artboard, SVG for selection and handles |
| Desktop                            | Electron, which brings the same Chromium to every system                               |
| Interface                          | Vue 3 with VueUse, Reka UI for the behavior of controls, Tailwind CSS 4                |
| Text editing                       | ProseMirror, inside the artboard's page                                                |
| Heavy computing                    | Rust, as WebAssembly, in `packages/engine`                                             |
| Raster export and shape operations | CanvasKit, which is Skia as WebAssembly                                                |
| Reading HTML and CSS               | parse5, `postcss-value-parser`, and the browser's own parser where there is one        |
| Colors                             | culori                                                                                 |
| Collaboration                      | Yjs for the document, Trystero for the connection                                      |
| Agents                             | The MCP SDK behind a Hono server, the AI SDK for the chat                              |
| Design JSX                         | Sucrase                                                                                |
| Build                              | Bun workspaces, Vite, tsdown for the packages                                          |
| Checks                             | TypeScript's Go compiler, oxlint, oxfmt, Steiger for the borders between packages      |
| Tests                              | Bun for units, Playwright for the app                                                  |

## Why the page is the canvas

Most design tools draw a picture of an interface, which someone then writes again as a page. The two are never quite the same. In Kalka the browser lays out and paints each layer from the CSS that will ship, so a grid, a font or a blur cannot look one way in the design and another on the site.

The price is an element for each layer. [Architecture](./architecture#the-canvas) explains how Kalka keeps that affordable: only artboards near the screen are live, and an edit touches only the elements it changes.

## Why there is no layout engine

The browser has one, and it is the one that counts. A second would have to agree with it to the pixel in every case, and would be wrong wherever it did not. What is not on the canvas, such as another page or a file on the command line, is laid out by a hidden frame or by Electron without a window.

## Why Electron

An app that borrows the system's web view gets WebKit on a Mac and on Linux and Chromium on Windows: three engines, three slightly different designs. Carrying Chromium costs disk space. It gives one result everywhere, access to the fonts installed on the computer, and a way to capture and print pages that never appear on the screen.

## Why some of it is Rust

Unpacking a large `.fig`, reading its records, parsing pages and finding what is under the pointer are pure computing, and Rust is several times faster at it. Where the work is mostly passing layers to and fro, the crossing costs more than it saves, and the code stays in TypeScript. Measure before moving anything: [Engine Bench](./engine-bench).
