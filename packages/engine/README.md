# @kalka/engine

Kalka's document engine, written in Rust (`crates/kalka-engine`) and compiled to WebAssembly. It does the computing work that Chromium does not need to do; Chromium keeps the layout and the pixels.

The WebAssembly ships inside the package as `src/wasm.generated.ts` and compiles synchronously on first use, in a page, a worker, Bun or Node. Where WebAssembly cannot run, such as a page whose Content Security Policy refuses it, every function returns `undefined` and the caller keeps its JavaScript path.

```ts
import { inflateRaw, sha1 } from '@kalka/engine'

const digest = sha1(bytes) ?? sha1InJavaScript(bytes)
const canvas = inflateRaw(deflated) ?? inflateSync(deflated)
```

- `inflateRaw(data)` and `deflateRaw(data, level)`: raw DEFLATE, as `fflate` reads and writes it. Inflating a large `.fig` canvas is about four times faster than `fflate`.
- `sha1(data)`: the 20-byte SHA-1 digest, the same bytes as `@noble/hashes`, two to four times faster.
- `parseKalkaPage(html, names)`: a Kalka folder's page parsed with html5ever as browsers parse it, each element's `style` read into declarations, as one JSON value; `parsePage` in `@kalka/core` checks it and falls back to parse5 for the same tree.
- `GraphStore.create()`: one document's layers in the engine's memory rather than as JavaScript objects. A layer is a slot number; its tree and its place, size, rotation and opacity sit in columns, and every other field is kept in a compact binary form, left out while it equals the field's default. 60,000 layers of `material3.fig` take 95 MB there against 398 MB as objects. The scene graph does not use it yet.
- `SpatialIndex.create()`: an R-tree of boxes ([rstar](https://docs.rs/rstar)) in the engine's memory, each named by a slot number. Boxes go in by batches of `slot, minX, minY, maxX, maxY`, and `query` returns the slots touching a rectangle. The scene graph keeps one per document to hit test large pages.
- `HTMLSource.create(html)`: written HTML and CSS kept exactly as they are. `edit` changes one attribute, style property, text or element and leaves every other character; `shown` gives the text a canvas displays, each element marked with the id edits name it by; `elements` tells the tag, attributes and words of an element and all in it.
- `setEngineEnabled(false)` sends every call back to JavaScript, to compare the two or as a way out.

After changing the crate, run `bun run --cwd packages/engine build:wasm` (Rust from `crates/kalka-engine/rust-toolchain.toml`) and commit `src/wasm.generated.ts`. CI rebuilds it and fails when the committed module does not match.
