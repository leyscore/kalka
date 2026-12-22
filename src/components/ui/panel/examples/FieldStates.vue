<script setup lang="ts">
import { TooltipProvider } from 'reka-ui'
import { reactive, type Component } from 'vue'
import IconMore from '~icons/hugeicons/ellipsis'
import IconEye from '~icons/hugeicons/eye'
import IconLink from '~icons/hugeicons/link'
import IconRotate from '~icons/hugeicons/rotate-ccw'
import IconSquare from '~icons/hugeicons/square'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import PanelFieldGroup from '../PanelFieldGroup.vue'
import PanelGrid from '../PanelGrid.vue'
import PanelHeader from '../PanelHeader.vue'
import PanelSection from '../PanelSection.vue'

/** A rectangle's properties, with a field in every state a selection can leave it in. */
interface Field {
  label: string
  /** The accessible name, where it says more than the label. */
  name?: string
  value: string | number
  look?: { state?: 'mixed' | 'bound'; readonly?: boolean; disabled?: boolean }
  /** Drawn as a list, or as segments across the whole row, instead of a text field. */
  choices?: { as: 'select' | 'segments'; options: { value: string; label: string }[] }
}

interface RowAction {
  label: string
  icon: Component
  size?: 'md'
}

interface Section {
  label: string
  /** The button in the section's header, and the one at the end of its row. */
  action?: RowAction
  rail?: RowAction
  fields: Field[]
}

const choicesOf = (...labels: string[]) =>
  labels.map((label) => ({ value: label.toUpperCase(), label }))

const sections = reactive<Section[]>([
  {
    label: 'Layout',
    action: { label: 'Reset layout', icon: IconRotate },
    rail: { label: 'Constrain proportions', icon: IconLink, size: 'md' },
    fields: [
      { label: 'Width', value: 320 },
      { label: 'Height', value: 240 }
    ]
  },
  {
    label: 'Appearance',
    rail: { label: 'Toggle visibility', icon: IconEye },
    fields: [
      {
        label: 'Blend mode',
        value: 'NORMAL',
        choices: { as: 'select', options: choicesOf('Normal', 'Multiply', 'Screen') }
      },
      {
        label: 'Opacity',
        name: 'Mixed opacity',
        value: 'Mixed',
        look: { state: 'mixed', readonly: true }
      }
    ]
  },
  {
    label: 'States',
    fields: [
      {
        label: 'Bound',
        name: 'Bound value',
        value: 'spacing/md',
        look: { state: 'bound', readonly: true }
      },
      { label: 'Disabled', name: 'Disabled value', value: 16, look: { disabled: true } },
      {
        label: 'Alignment',
        value: 'CENTER',
        choices: { as: 'segments', options: choicesOf('Left', 'Center', 'Right') }
      }
    ]
  }
])
</script>

<template>
  <TooltipProvider>
    <div class="w-[320px] overflow-hidden rounded-lg border border-border bg-panel shadow-xl">
      <PanelHeader>
        <template #icon><IconSquare class="size-3.5" /></template>
        <span role="heading" aria-level="2">Rectangle</span>
        <template #actions>
          <IconButton label="Selection actions"><IconMore class="size-3.5" /></IconButton>
        </template>
      </PanelHeader>

      <PanelSection v-for="{ label, action, rail, fields } in sections" :key="label" :label="label">
        <template v-if="action" #actions>
          <IconButton :label="action.label">
            <component :is="action.icon" class="size-3.5" />
          </IconButton>
        </template>
        <component
          :is="rail ? PanelGrid : 'div'"
          v-bind="rail ? { columns: 2 } : { class: 'grid grid-cols-2 gap-1.5' }"
        >
          <PanelFieldGroup
            v-for="field in fields"
            :key="field.label"
            :label="field.label"
            :class="{ 'col-span-2': field.choices?.as === 'segments' }"
          >
            <component
              :is="field.choices.as === 'select' ? AppSelect : SegmentedControl"
              v-if="field.choices"
              v-model="field.value"
              data-story-control
              :label="field.label"
              :options="field.choices.options"
              :class="{ 'w-full': field.choices.as === 'segments' }"
            />
            <AppInput
              v-else
              v-model="field.value"
              v-bind="field.look"
              data-story-control
              tone="panel"
              size="xs"
              :aria-label="field.name ?? field.label"
            />
          </PanelFieldGroup>
          <template v-if="rail" #actions>
            <IconButton :label="rail.label" :size="rail.size">
              <component :is="rail.icon" class="size-3.5" />
            </IconButton>
          </template>
        </component>
      </PanelSection>
    </div>
  </TooltipProvider>
</template>
