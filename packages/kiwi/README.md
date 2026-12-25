# @kalka/kiwi

Reads and writes the binary encoding inside Figma's files and clipboard.

It turns bytes into records and back, and knows nothing of what a record means. `@kalka/fig` opens a whole `.fig` file with it and makes layers of the records.

## Credits and licensing

[Kiwi](https://github.com/evanw/kiwi), the schema-based binary format this
package reads and writes, is by Evan Wallace. The schema runtime is written for
Kalka and keeps the interface of the original JavaScript implementation, which is
copyright (c) 2016–2023 Evan Wallace under the MIT License; see
[`NOTICE`](./NOTICE).

This package is not on npm yet: use it from a clone of the [repository](https://github.com/leyscore/kalka), after `bun install` and `bun run build:packages`.

## Package-local checks

```sh
cd packages/kiwi
bun run check
```

Package scripts:

- `bun run test` — package-local Bun tests for the schema runtime, and for Figma's schema, messages, and containers
- `bun run typecheck` — the types of the sources and the tests
- `bun run build` — the published files, in `dist`
- `bun run smoke:dist` — writes and reads a file with what was built
- `bun run check` — all of these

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
const { decodePoint, encodePoint } = compileSchema(schema)
const bytes = encodePoint({ x: 12, y: 24 })
const point = decodePoint(bytes)
```

## Figma Kiwi codec

```ts
import { encodeMessage, initCodec, nodeChangesMessage } from '@kalka/kiwi/fig/codec'
import { stringToGuid } from '@kalka/kiwi/fig/guid'

await initCodec()

const message = nodeChangesMessage(
  [
    {
      guid: stringToGuid('1:1'),
      phase: 'CREATED',
      type: 'RECTANGLE',
      name: 'Card',
      size: { x: 320, y: 180 }
    }
  ],
  { sessionID: 1, reconnectSequenceNumber: 1 }
)

const encoded = encodeMessage(message)
```

Values have the names of Figma's schema. A shape that leaves out what two others share is `XOR` there, and `EXCLUDE` in Kalka.

## FIG Kiwi containers

```ts
import { buildFigKiwi, parseFigKiwiChunks } from '@kalka/kiwi/fig/container'

const container = buildFigKiwi(deflatedSchema, message)
const [schemaBytes, messageBytes] = parseFigKiwiChunks(container) ?? []
```

## Reading the canvas of a file

```ts
import { decodeFigKiwiCanvas } from '@kalka/kiwi/fig/parse'

const { nodeChanges, blobs } = decodeFigKiwiCanvas(canvasBytes)
```

A `.fig` file is an archive with this canvas and the images. `parseFigBuffer()` of `@kalka/fig` opens it, and `@kalka/core/io` makes a document of it.

## GUID helpers

```ts
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'

guidToString({ sessionID: 1, localID: 42 }) // '1:42'
stringToGuid('1:42') // { sessionID: 1, localID: 42 }
```

## Public subpaths

- `@kalka/kiwi`
- `@kalka/kiwi/schema-runtime`
- `@kalka/kiwi/fig`
- `@kalka/kiwi/fig/codec`
- `@kalka/kiwi/fig/container`
- `@kalka/kiwi/fig/guid`
- `@kalka/kiwi/fig/parse`

It imports nothing from Core, Vue, the app, the CLI or the MCP server.
