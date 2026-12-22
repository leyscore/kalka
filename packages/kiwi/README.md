# @kalka/kiwi

Scene-graph-agnostic Kiwi runtime utilities for Kalka.

This package owns pure Kiwi schema parsing, Figma Kiwi schema data, low-level Figma message encode/decode, raw `fig-kiwi` container helpers, and GUID formatting. Complete `.fig` archive parsing lives in `@kalka/fig`; SceneGraph integration remains outside this package.

## Credits and licensing

[Kiwi](https://github.com/evanw/kiwi), the schema-based binary format this
package reads and writes, is by Evan Wallace. The schema runtime is written for
Kalka and keeps the interface of the original JavaScript implementation, which is
copyright (c) 2016–2023 Evan Wallace under the MIT License; see
[`NOTICE`](./NOTICE).

```sh
bun add @kalka/kiwi
```

## Package-local checks

```sh
cd packages/kiwi
bun run check
```

Package scripts:

- `bun run test` — package-local Bun tests for the schema runtime, and for Figma's schema, messages, and containers
- `bun run typecheck` — type-checks `src`, tests, and package scripts
- `bun run build` — builds the distributable `dist` entrypoints
- `bun run smoke:dist` — imports built output and exercises the public API
- `bun run check` — runs typecheck, tests, build, and dist smoke in sequence

## Schema runtime

```ts
import { compileSchema, parseSchema, validateSchema } from '@kalka/kiwi/schema-runtime'

const schema = parseSchema(`
message Point {
  float x = 1;
  float y = 2;
}
`)

validateSchema(schema)
const codec = compileSchema(schema)
const bytes = codec.encodePoint({ x: 12, y: 24 })
const point = codec.decodePoint(bytes)
```

## Figma Kiwi codec

```ts
import { nodeChangesMessage, encodeMessage, initCodec } from '@kalka/kiwi/fig/codec'

await initCodec()

const message = nodeChangesMessage(
  [
    {
      guid: { sessionID: 1, localID: 1 },
      phase: 'CREATED',
      type: 'RECTANGLE',
      name: 'Card',
      size: { x: 320, y: 180 }
    }
  ],
  { sessionID: 1, reconnectSequenceNumber: 1 }
)

const bytes = encodeMessage(message)
```

Boolean operation payloads use Figma's Kiwi enum names. SceneGraph `EXCLUDE` is a core-level concept and should be serialized as Kiwi `XOR` before calling the low-level codec.

## FIG Kiwi containers

```ts
import { buildFigKiwi, parseFigKiwiChunks } from '@kalka/kiwi/fig/container'

const container = buildFigKiwi(deflatedSchema, message)
const chunks = parseFigKiwiChunks(container)
```

## Raw `fig-kiwi` payload decoding

```ts
import { decodeFigKiwiCanvas } from '@kalka/kiwi/fig/parse'

const decoded = decodeFigKiwiCanvas(canvasBytes)
console.log(decoded.nodeChanges.length, decoded.blobs.length)
```

Use `parseFigBuffer()` from `@kalka/fig` for complete zipped `.fig` files, including image resources. Use `@kalka/core/io` for conversion into an editable `SceneGraph`.

## GUID helpers

```ts
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'

const id = guidToString({ sessionID: 1, localID: 42 })
const guid = stringToGuid('1:42')
```

## Public subpaths

- `@kalka/kiwi`
- `@kalka/kiwi/schema-runtime`
- `@kalka/kiwi/fig`
- `@kalka/kiwi/fig/codec`
- `@kalka/kiwi/fig/container`
- `@kalka/kiwi/fig/guid`
- `@kalka/kiwi/fig/parse`

`@kalka/kiwi` must not import `@kalka/core`, `#core/*`, app code, Vue code, CLI code, or MCP code.
