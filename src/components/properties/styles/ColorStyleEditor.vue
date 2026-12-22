<script setup lang="ts">
import { computed } from 'vue'

import { copyFills, type Fill, type SceneNode } from '@kalka/scene-graph'
import { BLACK } from '@kalka/scene-graph/constants'
import { useI18n } from '@kalka/vue'

import { useStyleEdit } from '@/app/editor/styles/edit'
import FillPicker from '@/components/fill-picker/FillPicker.vue'
import { fillLabel } from '@/components/properties/fill-label'
import { topFirst } from '@/components/properties/item-list/order'
import PaintField from '@/components/properties/paint/PaintField.vue'
import PaintValue from '@/components/properties/paint/PaintValue.vue'

import StyleNameField from './StyleNameField.vue'
import StyleValueRow from './StyleValueRow.vue'
import StyleValueSection from './StyleValueSection.vue'

/**
 * A colour style's name and paints, as Figma's Edit color style shows them. A change is made to
 * the style and every fill and stroke using it in one undo step; a picker shows its edits live and
 * records them when it closes.
 */
const { definition } = defineProps<{ definition: SceneNode }>()
const { panels } = useI18n()
const edit = useStyleEdit(() => definition)
const paints = computed(() => topFirst(definition.fills))

const replaced = (index: number, fill: Fill) => ({
  fills: definition.fills.map((own, at) => (at === index ? fill : own))
})
const change = (index: number, fill: Fill) => edit.commit(replaced(index, fill))
const preview = (index: number, fill: Fill) => edit.preview(replaced(index, fill))

/** A new paint is opaque black, drawn in front, as in Figma. */
function add() {
  const paint: Fill = { type: 'SOLID', color: { ...BLACK }, opacity: 1, visible: true }
  edit.commit({ fills: [...copyFills(definition.fills), paint] })
}
</script>

<template>
  <div class="flex flex-col gap-3" data-test-id="fill-style-editor">
    <StyleNameField :definition="definition" />
    <StyleValueSection
      :label="panels.fill"
      :add-label="panels.addFill"
      data-test-id="fill-style-add-paint"
      @add="add"
    >
      <StyleValueRow
        v-for="{ item: fill, index } in paints"
        :key="index"
        :visible="fill.visible"
        :remove-label="panels.removeFill"
        @toggle="change(index, { ...fill, visible: !fill.visible })"
        @remove="edit.commit({ fills: definition.fills.toSpliced(index, 1) })"
      >
        <PaintField
          class="w-full flex-none"
          :opacity="fill.opacity"
          :opacity-label="panels.opacity"
          @update:opacity="preview(index, { ...fill, opacity: $event })"
          @commit:opacity="change(index, { ...fill, opacity: $event })"
        >
          <template #preview>
            <FillPicker
              :fill="fill"
              @update="preview(index, $event)"
              @open-change="$event || edit.settle()"
              @settle="edit.settle()"
              @cancel="edit.settle()"
            />
          </template>
          <template #value>
            <PaintValue
              v-if="fill.type === 'SOLID'"
              :color="fill.color"
              :label="panels.fill"
              @update="change(index, { ...fill, color: $event })"
            />
            <span v-else class="min-w-0 flex-1 truncate font-mono text-xs text-surface">
              {{ fillLabel(fill) }}
            </span>
          </template>
        </PaintField>
      </StyleValueRow>
    </StyleValueSection>
  </div>
</template>
