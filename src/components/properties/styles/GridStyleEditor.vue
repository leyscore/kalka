<script setup lang="ts">
import type { LayoutGrid, SceneNode } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import { useStyleEdit } from '@/app/editor/styles/edit'
import { defaultLayoutGrid } from '@/components/properties/layout/guides/defaults'
import LayoutGridList from '@/components/properties/layout/guides/LayoutGridList.vue'

import StyleNameField from './StyleNameField.vue'
import StyleValueSection from './StyleValueSection.vue'

/**
 * A grid style's name and layout guides, as Figma's Edit grid style shows them, with the guides'
 * own controls. A change is made to the style and every frame using it in one undo step.
 */
const { definition } = defineProps<{ definition: SceneNode }>()
const { panels } = useI18n()
const edit = useStyleEdit(() => definition)
const own = (grids: LayoutGrid[]) => ({ layoutGrids: structuredClone(grids) })
</script>

<template>
  <div class="flex flex-col gap-3" data-test-id="grid-style-editor">
    <StyleNameField :definition="definition" />
    <StyleValueSection
      :label="panels.layoutGrids"
      :add-label="panels.addLayoutGrid"
      data-test-id="grid-style-add-guide"
      @add="edit.commit(own([...definition.layoutGrids, defaultLayoutGrid()]))"
    >
      <LayoutGridList
        :grids="definition.layoutGrids"
        @change="edit.commit(own($event))"
        @scrub="edit.preview(own($event))"
        @scrub-end="edit.settle()"
      />
    </StyleValueSection>
  </div>
</template>
