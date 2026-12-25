# @kalka/vue

Make an editor of your own from the parts of [Kalka](https://kalka.design). `@kalka/core` holds the document, its history and every edit; this package puts them on screen with Vue. It gives a canvas, components that have behavior and no looks, and composables that follow the document. The look is yours.

These packages are not on npm yet: use them from a clone of the [repository](https://github.com/leyscore/kalka), after `bun install` and `bun run build:packages`.

Vue 3.5 is a peer dependency. `canvaskit-wasm` is another, and optional: only work on paths and pixels needs it.

## A page with a shape on it

```vue
<script setup lang="ts">
import { reactive, useTemplateRef } from 'vue'

import { createDefaultEditorState, createEditor } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'
import { domSceneVectorElement, provideEditor, useDomScene } from '@kalka/vue'

const graph = new SceneGraph()
const state = reactive(createDefaultEditorState(graph.getPages()[0].id))
const editor = createEditor({ graph, state })
provideEditor(editor)

const board = editor.createShape('FRAME', 40, 40, 360, 240)
editor.createShape('ELLIPSE', 30, 30, 80, 80, board)

useDomScene(useTemplateRef<HTMLElement>('stage'), editor, {
  vectorElement: domSceneVectorElement(editor)
})
</script>

<template>
  <div ref="stage" style="position: relative; overflow: hidden; height: 100dvh" />
</template>
```

Each artboard is an iframe that the browser lays out and paints.

## What there is

- **Around the canvas**: `useDomScene` draws the page, `useCanvasInput` takes the pointer, `useSVGOverlay` draws the selection.
- **Components**: a `Root` finds the editor by itself and gives its slot values and `actions`, as `ToolbarRoot`, `PageListRoot`, `LayerTreeRoot` and `PositionControlsRoot` do. Fields such as `NumberFieldRoot` and `ColorPickerRoot` know no editor and go anywhere.
- **Composables**: `useSelectionState`, `usePosition`, `useLayout`, `useTypography` and others read all the selected layers at once, and change them.
- **Commands and words**: `useEditorCommands`, `useMenuModel`, and messages in the languages of Kalka.

`packages/vue/example` in the repository is a small editor with tools, layers and fields. After `bun install` and `bun run build:packages`, start it with `bunx vite packages/vue/example`.

The [guide](https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/sdk/index.md) explains the rest, and building the documentation (`bun run docs:dev`) gives the list of every component and composable with its props, events and slots.
