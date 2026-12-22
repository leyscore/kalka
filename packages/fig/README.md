# @kalka/fig

Reads `.fig` files into Kalka's scene graph, and writes them back.

```ts
import { createFigDocumentSession, parseFigBuffer } from '@kalka/fig'

// The records of a file, as Figma saved them.
const { nodeChanges, blobs, images } = parseFigBuffer(bytes)

// A document, whose pages are read when they are asked for.
const session = createFigDocumentSession(bytes)
session.loadPage(session.pages[0].id)
session.graph.getPages()
```

| Import                          | For                                                                      |
| ------------------------------- | ------------------------------------------------------------------------ |
| `@kalka/fig`                    | archives, documents, patches of an archive, what Figma cannot show       |
| `@kalka/fig/node-change`        | one record to a layer and back: paints, text, vectors, styles, variables |
| `@kalka/fig/instance-overrides` | what an instance shows, and how it is linked to its component            |
| `@kalka/fig/clipboard`          | what Figma puts on the clipboard                                         |

By default a file that names a missing layer or component is an error. Files from Figma often do:
pass functions such as `onMissingComponent` to be told instead, and go on.

Most programs want `@kalka/core/io`, which adds what this package leaves out: workers, fonts, text
shaping, thumbnails, and saving only what changed. The Kiwi format itself is in `@kalka/kiwi`.

How it works is in [docs](./docs/README.md). `bun run check` in this folder runs the types, the
tests and a try of the built package.
