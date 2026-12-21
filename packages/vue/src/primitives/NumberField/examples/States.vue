<script setup lang="ts">
import { ref, shallowRef } from 'vue'

import { MIXED } from '#vue/controls/node-props/use'
import NumberFieldInput from '#vue/primitives/NumberField/NumberFieldInput.vue'
import NumberFieldRoot from '#vue/primitives/NumberField/NumberFieldRoot.vue'
import NumberFieldValue from '#vue/primitives/NumberField/NumberFieldValue.vue'
import {
  NumberFieldLeading,
  NumberFieldMenu,
  NumberFieldTrailing,
  NumberFieldUnit
} from '#vue/primitives/NumberField/parts'

interface StateExample {
  name: string
  value: number | symbol
  boxClass?: string
  valueClass?: string
  disabled?: boolean
  bound?: boolean
  /** What the value is bound to, shown after it. */
  token?: string
}

const width = shallowRef<number | symbol>(24)

const states = ref<StateExample[]>([
  { name: 'Mixed', value: MIXED, valueClass: 'text-[var(--vp-c-text-2)]' },
  { name: 'Disabled', value: 16, disabled: true, boxClass: 'text-[var(--vp-c-text-2)] opacity-60' },
  {
    name: 'Bound',
    value: 8,
    bound: true,
    boxClass: 'text-[var(--vp-c-brand-1)]',
    token: 'gap/md'
  }
])

const box =
  'flex h-[26px] items-center overflow-hidden rounded border border-transparent bg-[var(--vp-c-bg-alt)] text-xs outline-none focus-within:border-[var(--vp-c-brand-1)]'
const square = 'flex size-[26px] items-center justify-center text-[var(--vp-c-text-2)]'
const input = 'min-w-0 flex-1 border-0 bg-transparent outline-none'
</script>

<template>
  <div
    class="w-full max-w-[520px] rounded-lg border border-[var(--vp-c-divider)] bg-[var(--vp-c-bg-soft)] p-5 text-[var(--vp-c-text-1)]"
  >
    <p class="mb-1 text-xs font-semibold">Interactive anatomy</p>
    <p class="mb-2 text-[11px] text-[var(--vp-c-text-2)]">Try +10, *2, 50%, or 12*8+4</p>
    <NumberFieldRoot
      v-slot="{ actions, attrs, editing }"
      v-model="width"
      aria-label="Interactive number field"
      :min="0"
      :max="200"
      :step="2"
    >
      <div
        :class="[box, 'w-56']"
        v-bind="attrs"
        @pointerdown="editing || actions.startScrub($event)"
      >
        <NumberFieldLeading class="px-2 text-[var(--vp-c-text-2)]">W</NumberFieldLeading>
        <NumberFieldInput :class="input" />
        <NumberFieldValue class="min-w-0 flex-1 truncate" />
        <NumberFieldUnit class="pr-1 text-[var(--vp-c-text-2)]">px</NumberFieldUnit>
        <NumberFieldTrailing :class="square">R</NumberFieldTrailing>
        <NumberFieldMenu :class="square">M</NumberFieldMenu>
      </div>
    </NumberFieldRoot>

    <div class="mt-5 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
      <div v-for="state in states" :key="state.name">
        <p class="mb-1 text-[11px] text-[var(--vp-c-text-2)]">{{ state.name }}</p>
        <NumberFieldRoot
          v-slot="{ actions, attrs, editing }"
          v-model="state.value"
          :aria-label="`${state.name} number field`"
          :disabled="state.disabled"
          :bound="state.bound"
        >
          <div
            :class="[box, 'min-w-0 px-2', state.boxClass]"
            v-bind="attrs"
            @pointerdown="editing || actions.startScrub($event)"
          >
            <NumberFieldInput :class="input" />
            <NumberFieldValue :class="state.valueClass" />
            <NumberFieldUnit v-if="state.token" class="ml-1">{{ state.token }}</NumberFieldUnit>
          </div>
        </NumberFieldRoot>
      </div>
    </div>
  </div>
</template>
