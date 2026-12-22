<script setup lang="ts">
import { computed } from 'vue'

import { usePanelMessages } from '@kalka/vue'

import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import BehaviourBindingField from './BehaviourBindingField.vue'
import BehaviourRangeFields from './BehaviourRangeFields.vue'
import type { BehaviourRow } from './rows'

/** One thing the control has: a part a slot draws, a value a property holds, or a range. */
const { row } = defineProps<{ row: BehaviourRow }>()
const panels = usePanelMessages()

const missing = computed(() => row.kind === 'link' && row.required && !row.propertyId)

const wording = computed(() => {
  const p = panels.value
  if (row.kind !== 'link') return null
  if (row.source === 'slot') {
    return {
      choose: p.behaviourChooseSlot,
      none: p.behaviourNoSlots,
      create: p.behaviourAddSlot({ name: row.label })
    }
  }
  return {
    choose: p.behaviourChooseProperty,
    none: p.noComponentProperties,
    create: row.source === 'text' ? p.behaviourAddTextLayer : p.behaviourAddVariants
  }
})

/** The two choices of a value drawn by variants; changing one keeps the other. */
const choices = computed(() => {
  const sides = row.kind === 'link' ? row.sides : undefined
  if (!sides) return null
  const { off, on, set, values } = sides
  return {
    options: values.map((value) => ({ value, label: value })),
    fields: [
      { label: panels.value.behaviourOnValue, value: on, set: (next: string) => set(next, off) },
      { label: panels.value.behaviourOffValue, value: off, set: (next: string) => set(on, next) }
    ]
  }
})
</script>

<template>
  <PanelFieldGroup
    :data-missing="missing || undefined"
    :data-row="row.id"
    :label="row.label"
    :ui="{ label: 'group-data-[missing]:text-issue-warning', root: 'group' }"
  >
    <BehaviourRangeFields
      v-if="row.kind === 'range'"
      :data-property="`behaviour-value-${row.id}`"
      :range="row.range"
      @change="row.set"
    />
    <BehaviourBindingField
      v-else-if="wording"
      :create-label="wording.create"
      :data-property="`behaviour-${row.source === 'slot' ? 'part' : 'value'}-${row.id}`"
      :empty-label="wording.none"
      :label="row.label"
      :missing="missing"
      :options="row.options"
      :placeholder="wording.choose"
      :property-id="row.propertyId"
      @bind="row.bind"
      @create="row.create"
    />
    <div v-if="choices" class="mt-1 grid grid-cols-2 gap-1">
      <AppSelect
        v-for="field in choices.fields"
        :key="field.label"
        :label="field.label"
        :model-value="field.value"
        :options="choices.options"
        @update:model-value="field.set"
      />
    </div>
  </PanelFieldGroup>
</template>
