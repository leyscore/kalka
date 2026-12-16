---
title: useDomScene
description: Draw a Kalka editor's current page as real DOM, laid out and painted by the browser.
---

# useDomScene

`useDomScene()` draws the editor's current page inside an element you give it. Each artboard is a sandboxed iframe: the browser lays out and paints every layer, so what the canvas shows is the HTML and CSS the document holds.

It handles:

- projecting the page's artboards into DOM and patching them as the graph changes
- following the view's pan and zoom
- fonts, images, vectors and boolean operations
- previews of layers not in the document yet, such as JSX an agent is still writing

Editor feedback, such as selection, handles, labels and rulers, is drawn over it by `useSVGOverlay()`.

## Usage

```vue
<script setup lang="ts">
import { ref } from 'vue'

import { domSceneVectorElement, useDomScene, useEditor } from '@kalka/vue'

const sceneRef = ref<HTMLElement | null>(null)
const editor = useEditor()

useDomScene(sceneRef, editor, { vectorElement: domSceneVectorElement(editor) })
</script>

<template>
  <div ref="sceneRef" class="relative size-full overflow-hidden" />
</template>
```

## Options

- `getRenderState` — the view this pane draws; defaults to `editor.state`.
- `vectorElement` — draws vector layers; `domSceneVectorElement(editor)` is the default renderer.
- `onPresented` — called once the DOM shows a scene version.
- `onPatched` — called after each frame that changed the DOM, with the artboards it touched.
- `previews` — layers not in the document yet, drawn over it.

## Related APIs

- [useCanvasInput](./use-canvas-input)
- [useEditor](./use-editor)
