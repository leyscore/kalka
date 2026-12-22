<script setup lang="ts">
import { reactive } from 'vue'

import type { BoundEditPolicy } from '@kalka/vue'

import Field from './Field.vue'
import { spacingBindings } from './spacing'

interface Case {
  caption: string
  /** The field's accessible name. */
  name: string
  size: number
  /** The variable each layer behind the field uses, or none. */
  variables: readonly (string | null)[]
  policy?: BoundEditPolicy
  status?: 'disabled' | 'derived'
}

const SIZES = new Map([
  ['Space/sm', 8],
  ['Space/md', 16],
  ['Space/lg', 24]
])

const cases = reactive<Case[]>([
  { caption: 'Unbound', name: 'Unbound field', size: 12, variables: [null] },
  { caption: 'Detach on edit', name: 'Detach bound field', size: 16, variables: ['Space/md'] },
  {
    caption: 'Read only',
    name: 'Readonly bound field',
    size: 24,
    variables: ['Space/lg'],
    policy: 'readonly-when-bound'
  },
  {
    caption: 'Edit variable',
    name: 'Edit variable field',
    size: 16,
    variables: ['Space/md'],
    policy: 'edit-variable'
  },
  { caption: 'Mixed', name: 'Mixed binding field', size: 0, variables: ['Space/sm', 'Space/lg'] },
  {
    caption: 'Disabled',
    name: 'Disabled bound field',
    size: 16,
    variables: ['Space/md'],
    status: 'disabled'
  },
  {
    caption: 'Derived by auto layout',
    name: 'Derived bound field',
    size: 8,
    variables: ['Space/sm'],
    status: 'derived'
  }
])

const layersOf = ({ name, variables }: Case) => variables.map((_, index) => `${name} ${index}`)
const provider = spacingBindings(
  SIZES,
  new Map(
    cases.flatMap((entry) =>
      layersOf(entry).flatMap((layer, index): [string, string][] => {
        const variable = entry.variables[index]
        return variable === null ? [] : [[layer, variable]]
      })
    )
  )
)
</script>

<template>
  <figure class="w-80 overflow-hidden rounded-lg border border-border bg-panel shadow-xl">
    <figcaption class="border-b border-border px-3 py-2 text-[11px] text-muted">
      <strong class="block text-xs font-semibold text-surface">Binding field states</strong>
      Pill at rest, resolved value while editing
    </figcaption>
    <div class="grid grid-cols-2 gap-1.5 p-3 [&>:last-child]:col-span-2">
      <div v-for="entry in cases" :key="entry.name" class="space-y-1 text-[11px]">
        <span class="text-muted">{{ entry.caption }}</span>
        <Field
          v-model="entry.size"
          :layers="layersOf(entry)"
          :name="entry.name"
          :policy="entry.policy"
          :provider="provider"
          :status="entry.status"
        />
      </div>
    </div>
  </figure>
</template>
