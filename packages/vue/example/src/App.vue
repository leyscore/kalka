<script setup lang="ts">
import { reactive, useTemplateRef } from 'vue'

import { createDefaultEditorState, createEditor } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'
import {
  domSceneVectorElement,
  inputNumberValue,
  LayerTreeRoot,
  PageListRoot,
  PositionControlsRoot,
  provideEditor,
  ToolbarItem,
  ToolbarRoot,
  useDomScene
} from '@kalka/vue'

/** A small editor: tools above, pages and layers on the left, the selected layers on the right. */
const graph = new SceneGraph()
const editor = createEditor({
  graph,
  state: reactive(createDefaultEditorState(graph.getPages()[0].id))
})
provideEditor(editor)

// A card with a picture on it, so that there is something to select.
const card = editor.createShape('FRAME', 80, 80, 320, 360)
editor.createShape('RECTANGLE', 24, 24, 272, 180, card)
editor.createShape('ELLIPSE', 24, 228, 56, 56, card)

// The browser lays out and paints the page as real DOM inside the stage.
useDomScene(useTemplateRef<HTMLElement>('stage'), editor, {
  vectorElement: domSceneVectorElement(editor)
})

const PLACE = { X: ['x', 'xValue'], Y: ['y', 'yValue'] } as const
const SIZE = { Width: ['width', 'wValue'], Height: ['height', 'hValue'] } as const
const FIELDS = { ...PLACE, ...SIZE }
</script>

<template>
  <main>
    <header>
      <ToolbarRoot v-slot="{ tools }">
        <ToolbarItem v-for="{ key, label } in tools" :key v-slot="{ active, actions }" :tool="key">
          <button :aria-pressed="active" @click="actions.select">{{ label }}</button>
        </ToolbarItem>
      </ToolbarRoot>
    </header>

    <aside>
      <h2>Pages</h2>
      <PageListRoot v-slot="{ pages, currentPageId, actions }">
        <button
          v-for="{ id, name } in pages"
          :key="id"
          :aria-pressed="id === currentPageId"
          @click="actions.switch(id)"
        >
          {{ name }}
        </button>
      </PageListRoot>

      <h2>Layers</h2>
      <LayerTreeRoot v-slot="{ visibleRows, selectedIds, actions }">
        <button
          v-for="{ node, level } in visibleRows"
          :key="node.id"
          :aria-pressed="selectedIds.has(node.id)"
          :style="{ textIndent: `${level - 1}em` }"
          @click="actions.select(node.id, $event.shiftKey)"
          @dblclick="actions.toggleExpand(node.id)"
        >
          {{ node.name }}
        </button>
      </LayerTreeRoot>
    </aside>

    <section ref="stage" />

    <aside>
      <PositionControlsRoot v-slot="{ active, mixed, actions, ...values }">
        <h2>{{ active ? 'Position and size' : 'Nothing selected' }}</h2>
        <template v-if="active">
          <label v-for="([field, value], name) in FIELDS" :key="field">
            {{ name }}
            <input
              type="number"
              :value="values[value] === mixed ? undefined : values[value]"
              :placeholder="values[value] === mixed ? 'Mixed' : undefined"
              @change="actions.updateProp(field, inputNumberValue($event))"
            />
          </label>
        </template>
      </PositionControlsRoot>
    </aside>
  </main>
</template>

<style>
:root {
  color-scheme: dark;
  font: 13px system-ui;
}

body {
  margin: 0;
}

main {
  display: grid;
  grid-template: auto 1fr / 14rem 1fr 14rem;
  height: 100dvh;
}

header {
  grid-column: 1 / -1;
}

header,
aside {
  padding: 0.5rem;
  background: light-dark(#f4f4f4, #242424);
}

aside :is(button, label) {
  display: flex;
  justify-content: space-between;
  width: 100%;
  margin-block: 0.25rem;
}

h2 {
  font-size: 0.75rem;
  opacity: 0.6;
}

button {
  padding: 0.35rem 0.6rem;
  border: 0;
  border-radius: 0.4rem;
  background: none;
}

button:is(:hover, [aria-pressed='true']) {
  background: color-mix(in srgb, AccentColor 35%, transparent);
}

section {
  position: relative;
  overflow: hidden;
}

input {
  width: 6rem;
}
</style>
