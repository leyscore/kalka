<script setup lang="ts">
import { ref } from 'vue'

import type { BoundEditPolicy } from '#vue/controls/binding-provider/types'
import BindableValuePicker from '#vue/primitives/BindableValue/BindableValuePicker.vue'
import BindableValueRoot from '#vue/primitives/BindableValue/BindableValueRoot.vue'
import BindableValueTrigger from '#vue/primitives/BindableValue/BindableValueTrigger.vue'
import NumberFieldInput from '#vue/primitives/NumberField/NumberFieldInput.vue'
import NumberFieldRoot from '#vue/primitives/NumberField/NumberFieldRoot.vue'
import NumberFieldValue from '#vue/primitives/NumberField/NumberFieldValue.vue'

import { createExampleProvider, widthOf } from './provider'

interface PolicyExample {
  title: string
  label: string
  policy: BoundEditPolicy
  value: number
}

const provider = createExampleProvider({
  'detach-on-edit': 'space/md',
  'readonly-when-bound': 'space/lg',
  'edit-variable': 'space/md',
  'mixed-a': 'space/md',
  'mixed-b': 'space/lg'
})

/** One bound field per policy, on a layer of the same name. */
const fields = ref<PolicyExample[]>([
  {
    title: 'Detach on edit',
    label: 'Detach bound value',
    policy: 'detach-on-edit',
    value: 8
  },
  {
    title: 'Read-only bound',
    label: 'Readonly bound value',
    policy: 'readonly-when-bound',
    value: 8
  },
  {
    title: 'Edit variable',
    label: 'Edit bound variable',
    policy: 'edit-variable',
    value: 8
  }
])
</script>

<template>
  <div
    class="w-full max-w-[560px] space-y-5 rounded-lg border border-[var(--vp-c-divider)] bg-[var(--vp-c-bg-soft)] p-5 text-[var(--vp-c-text-1)]"
  >
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div v-for="field in fields" :key="field.policy">
        <p class="mb-1 text-[11px] text-[var(--vp-c-text-2)]">{{ field.title }}</p>
        <BindableValueRoot
          v-slot="{ stateAttrs }"
          :targets="[widthOf(field.policy)]"
          :value="field.value"
          :policy="field.policy"
          :provider
        >
          <NumberFieldRoot
            v-slot="{ actions, attrs, editing }"
            v-model="field.value"
            :aria-label="field.label"
          >
            <div
              class="flex h-[26px] items-center rounded bg-[var(--vp-c-bg-alt)] px-2 text-xs data-[bound]:text-[var(--vp-c-brand-1)]"
              v-bind="{ ...attrs, ...stateAttrs }"
              @pointerdown="editing || actions.startScrub($event)"
            >
              <NumberFieldInput class="min-w-0 flex-1 bg-transparent outline-none" />
              <NumberFieldValue />
            </div>
          </NumberFieldRoot>
        </BindableValueRoot>
      </div>

      <div>
        <p class="mb-1 text-[11px] text-[var(--vp-c-text-2)]">Mixed bindings</p>
        <BindableValueRoot
          v-slot="{ state, stateAttrs }"
          :targets="[widthOf('mixed-a'), widthOf('mixed-b')]"
          :value="0"
          :provider
        >
          <div
            aria-label="Mixed binding value"
            class="flex h-[26px] items-center rounded bg-[var(--vp-c-bg-alt)] px-2 text-xs text-[var(--vp-c-text-2)]"
            v-bind="stateAttrs"
          >
            {{ state }}
          </div>
        </BindableValueRoot>
      </div>
    </div>

    <BindableValueRoot
      v-slot="{ open, stateAttrs }"
      :targets="[widthOf('picker')]"
      :value="12"
      :provider
    >
      <div class="relative" v-bind="stateAttrs">
        <BindableValueTrigger
          aria-label="Choose binding"
          class="rounded bg-[var(--vp-c-bg-alt)] px-2 py-1 text-xs"
        >
          Choose variable
        </BindableValueTrigger>
        <BindableValuePicker v-if="open" v-slot="{ actions, variables }">
          <div
            class="absolute top-full left-0 z-10 mt-1 w-40 rounded border border-[var(--vp-c-divider)] bg-[var(--vp-c-bg-soft)] p-1"
          >
            <button
              v-for="{ id, name } in variables"
              :key="id"
              type="button"
              class="block w-full rounded px-2 py-1 text-left text-xs hover:bg-[var(--vp-c-bg-alt)]"
              @click="actions.bind(id)"
            >
              {{ name }}
            </button>
          </div>
        </BindableValuePicker>
      </div>
    </BindableValueRoot>
  </div>
</template>
