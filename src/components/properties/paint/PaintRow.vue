<script setup lang="ts">
import type { VNode } from 'vue'

import type { Fill } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'
import {
  BindableValueRoot,
  useColorBindingProvider,
  useI18n,
  type BindableValueActions,
  type OkHCLControls
} from '@kalka/vue'

import FillPicker from '@/components/fill-picker/FillPicker.vue'
import ColorVariablePicker from '@/components/properties/binding/ColorVariablePicker.vue'
import { fillLabel } from '@/components/properties/fill-label'
import { LIST_KINDS } from '@/components/properties/item-list/kinds'
import ListRow from '@/components/properties/item-list/ListRow.vue'

import { editPaint, paintTargets } from './edit'
import PaintField from './PaintField.vue'
import PaintValue from './PaintValue.vue'

/** One fill or stroke of the selection: its picker, hex color or variable, and opacity. */
const { flush, index, list, nodeIds, okhcl, paint } = defineProps<{
  list: 'fills' | 'strokes'
  paint: Fill
  index: number
  nodeIds: string[]
  okhcl: OkHCLControls | null
  /** Ends the list's own undo step before the color's begins. */
  flush: () => void
}>()
const emit = defineEmits<{
  /** Another paint from the picker. Several may come before the edit ends. */
  replace: [paint: Fill]
  /** Another color for a solid paint. */
  recolor: [color: Color]
  opacity: [opacity: number]
}>()
defineSlots<{
  /** A second line under the paint. */
  details?(): VNode[]
  /** Settings of the paint inside its picker. */
  settings?(): VNode[]
}>()

const { panels } = useI18n()
const provider = useColorBindingProvider()

/** A bound variable colors the swatch, but only a solid paint has one color to replace. */
function shown(resolved: Color | undefined): Fill {
  return paint.type === 'SOLID' && resolved ? { ...paint, color: resolved } : paint
}

function recolor(binding: BindableValueActions<Color>, color: Color) {
  if (editPaint(binding, flush, () => emit('recolor', color))) binding.commitMutation()
}
</script>

<template>
  <ListRow :list="list" :index="index">
    <BindableValueRoot
      v-slot="{ actions, bindingId, resolvedValue, state, variable }"
      :provider="provider"
      :targets="paintTargets(nodeIds, list, index)"
      :value="paint.color"
      :batch-label="list === 'fills' ? 'Change fill color' : 'Change stroke color'"
    >
      <PaintField
        :class="list === 'fills' ? 'w-full flex-none' : undefined"
        :opacity="paint.opacity"
        :opacity-label="panels.opacity"
        @update:opacity="emit('opacity', $event)"
      >
        <template #preview>
          <FillPicker
            :label="list === 'strokes' ? panels.stroke : undefined"
            :fill="shown(resolvedValue)"
            :okhcl="okhcl"
            :paint="list"
            :index="index"
            @update="editPaint(actions, flush, () => emit('replace', $event))"
            @open-change="!$event && actions.commitMutation()"
            @settle="actions.commitMutation()"
            @cancel="actions.cancelMutation()"
          >
            <template v-if="$slots.settings" #settings><slot name="settings" /></template>
          </FillPicker>
        </template>

        <template #value>
          <PaintValue
            v-if="paint.type === 'SOLID'"
            :color="paint.color"
            :resolved-color="resolvedValue"
            :variable-name="variable?.name ?? bindingId"
            :unavailable-label="state === 'unresolved' ? panels.unresolvedVariable : undefined"
            :label="panels[LIST_KINDS[list].title]"
            @update="recolor(actions, $event)"
          />
          <span
            v-else-if="list === 'fills'"
            class="min-w-0 flex-1 truncate font-mono text-xs text-surface"
          >
            {{ fillLabel(paint) }}
          </span>
        </template>

        <template v-if="list === 'strokes' || paint.type === 'SOLID'" #binding>
          <ColorVariablePicker :color="paint.color" />
        </template>
      </PaintField>
    </BindableValueRoot>

    <template v-if="$slots.details" #details><slot name="details" /></template>
  </ListRow>
</template>
