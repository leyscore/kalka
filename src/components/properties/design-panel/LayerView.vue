<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import { useEditorStore } from '@/app/editor/active-store'
import { layerTraits } from '@/app/editor/design-panel/subject'
import { designPanel } from '@/theme/panel/design'

import LayerHeader from './LayerHeader.vue'
import SelectionSections from './SelectionSections.vue'

/** One selected layer: what it is, what can be done with it, and all its properties. */
const { layer } = defineProps<{ layer: SceneNode }>()

const store = useEditorStore()
const traits = computed(() => layerTraits(store.graph, layer))
const target = computed(() => ({ id: layer.id, traits: traits.value }))
const classes = designPanel()
</script>

<template>
  <div data-test-id="design-panel-single" :class="classes.column()">
    <LayerHeader :layer="layer" :traits="traits" />
    <SelectionSections :layer="target" />
  </div>
</template>
