# @kalka/pen

Reads Pencil's `.pen` files into Kalka's scene graph.

```ts
import { parsePenFile } from '@kalka/pen'

const graph = parsePenFile(await file.text())
```

- `document.ts` is the file format, as Pencil writes it.
- `variables.ts` turns variables and themes into a collection and its modes, and answers `$name`.
- `layer.ts` converts one node into the fields of a layer, with `size.ts`, `layout.ts`, `paint.ts`, `text.ts`, and `vector.ts`.
- `instance.ts` fills instances from their components and applies what each one changes.
- `import.ts` runs those steps over a document.

The package depends on `@kalka/scene-graph` for the graph it builds, and never on `@kalka/core`.
