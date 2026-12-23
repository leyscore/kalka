# @kalka/core

Editor engine for [Kalka](https://kalka.design): the CanvasKit (Skia WASM) renderer, the layout runner that hands layers to a browser, the framework-agnostic editor with undo and selection, the Figma Plugin API compatibility layer, the AI/MCP tool definitions, clipboard and vector conversion, and format-neutral document I/O.

The app, the CLI, the MCP server and scripts without a screen all run on it, so it never touches the browser's DOM. Underneath are `@kalka/scene-graph`, `@kalka/fig`, `@kalka/kiwi` and `@kalka/pen`.

Everything can be imported from `@kalka/core`. To load less, import one part, such as `@kalka/core/io`, `@kalka/core/geometry` or `@kalka/core/canvaskit`; the `exports` of `package.json` list them all.

`compileScript`, from `@kalka/core/tools`, runs a script on a document. The script finds Figma's Plugin API under `figma`. Under `kalka` (`KalkaAPI`, from `@kalka/core/kalka-api`) is what Kalka can do beyond it, for example turn a component into a working Reka UI control:

```ts
import { FigmaAPI } from '@kalka/core/figma-api'
import { compileScript } from '@kalka/core/tools'

await compileScript(`
  const set = figma.currentPage.findOne((n) => n.name === 'Switch')
  kalka.setBehaviour(set, { kind: 'switch', values: { value: 'State' } })
`)(new FigmaAPI(graph))
```

- Programmable overview and SDK docs: https://github.com/leyscore/kalka/blob/main/packages/docs/programmable.md
- Source and issues: https://github.com/leyscore/kalka

MIT License.
