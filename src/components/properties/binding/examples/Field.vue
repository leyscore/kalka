<script setup lang="ts">
import {
  BindableValueRoot,
  NumberFieldInput,
  NumberFieldRoot,
  NumberFieldValue,
  type BindingProvider,
  type BindingTarget,
  type BoundEditPolicy
} from '@kalka/vue'

import VariableBindingPicker from '@/components/properties/binding/VariableBindingPicker.vue'
import { BindingPill, useBindingFieldUI } from '@/components/ui/binding'

/** A size in pixels that can follow a variable, put together from the parts of the panel's own. */
const { layers, name, provider, status } = defineProps<{
  name: string
  provider: BindingProvider<number>
  /** The layers whose width the field shows. */
  layers: readonly string[]
  policy?: BoundEditPolicy
  /** Why the field cannot be edited freely. */
  status?: 'disabled' | 'derived'
}>()
const size = defineModel<number>({ required: true })

const { root } = useBindingFieldUI()
const targets = layers.map((nodeId): BindingTarget => ({ nodeId, path: 'width' }))
const flags = { disabled: status === 'disabled', derived: status === 'derived' }

/** Dragging anywhere on the field changes its number, except on a button inside it. */
function scrub(event: PointerEvent, start: (event: PointerEvent) => void) {
  const onButton = event.target instanceof Element && event.target.closest('button') !== null
  if (!onButton) start(event)
}
</script>

<template>
  <BindableValueRoot
    v-slot="{ resolvedValue, state, stateAttrs, variable }"
    :policy
    :provider
    :targets
    :value="size"
  >
    <NumberFieldRoot v-slot="field" v-model="size" :aria-label="name" :disabled="flags.disabled">
      <div
        v-bind="{ ...field.attrs, ...stateAttrs }"
        :class="[
          'flex h-6 min-w-0 items-center rounded border border-transparent bg-panel-field text-xs text-surface outline-none focus-within:border-panel-focus hover:bg-panel-field-hover',
          root,
          flags.derived && 'text-muted'
        ]"
        @pointerdown="!field.editing && scrub($event, field.actions.startScrub)"
      >
        <NumberFieldInput class="min-w-0 flex-1 border-0 bg-transparent px-2 outline-none" />
        <NumberFieldValue class="flex min-w-0 flex-1 items-center overflow-hidden px-1">
          <template #default="{ isMixed, value }">
            <BindingPill
              v-if="variable && state === 'bound'"
              v-bind="flags"
              :label="variable.name"
              :tooltip="`${variable.name} · ${resolvedValue}px`"
            />
            <span v-else :class="['min-w-0 flex-1 truncate px-1', isMixed && 'text-muted']">
              {{ isMixed ? 'Mixed' : value }}
            </span>
          </template>
        </NumberFieldValue>
        <VariableBindingPicker
          v-bind="flags"
          create-label="Create number variable"
          create-name-placeholder="Variable name"
          create-submit-label="Create"
          detach-label="Detach variable"
          empty-label="No variables found"
          search-placeholder="Search variables"
          trigger-label="Apply variable"
        />
      </div>
    </NumberFieldRoot>
  </BindableValueRoot>
</template>
