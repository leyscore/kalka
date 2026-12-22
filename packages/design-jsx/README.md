# @kalka/design-jsx

Write a design as JSX and get layers a person can edit. The elements are `<Frame>`, `<Text>` and the like; helpers make paints, effects and design variables. Layers can be turned back into JSX too.

TypeScript has to know where the elements come from. Say it for the whole project, with `"jsx": "react-jsx"` and `"jsxImportSource": "@kalka/design-jsx"` in `tsconfig.json`, or at the top of one file:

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

`@kalka/scene-graph` and `@kalka/emit` are all it needs. Icons, SVG and layout are left to whoever draws: `@kalka/core/design-jsx` has them ready, and another engine passes its own to `createDesignJSXRenderer(services)`.
