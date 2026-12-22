# @kalka/design-jsx

Kalka design JSX: build editable scene trees with `<Frame>`, `<Text>`, and the other elements, style them with paint and effect helpers and design variables, and export scene nodes back to JSX.

Set the JSX import source in `tsconfig.json` (`"jsx": "react-jsx"`, `"jsxImportSource": "@kalka/design-jsx"`) or per file:

```tsx
/** @jsxImportSource @kalka/design-jsx */
import { renderTree } from '@kalka/core/design-jsx'
import { Frame, Text, solid } from '@kalka/design-jsx'
import { SceneGraph } from '@kalka/scene-graph'

const graph = new SceneGraph()
await renderTree(
  graph,
  <Frame w={240} px={16} py={12} fill={solid('#F4F5F7')}>
    <Text>Hello</Text>
  </Frame>
)
```

The same as text, as an agent sends it to the `render` tool, needs no compiler:

```ts
import { renderJSX } from '@kalka/core/design-jsx'

await renderJSX(graph, '<Frame w={240} px={16} py={12} bg="#F4F5F7"><Text>Hello</Text></Frame>')
```

A component that works as a control has the names of Reka UI's parts, in text as in TSX, where `Switch`, `Slider`, `Tabs` and the others are imported. Exporting it writes them back:

```tsx
<Switch.Root name="Sound" modelValue="Sound">
  <Component name="Sound=Off" w={48} h={28}>
    <Switch.Thumb x={3} y={3} w={22} h={22} />
  </Component>
  <Component name="Sound=On" w={48} h={28}>
    <Switch.Thumb x={23} y={3} w={22} h={22} />
  </Component>
</Switch.Root>
```

This package depends only on `@kalka/scene-graph` and `@kalka/emit`. Rendering needs icons, SVG conversion, and layout, which `@kalka/core/design-jsx` provides; other engines can supply their own through `createDesignJSXRenderer(services)`.
