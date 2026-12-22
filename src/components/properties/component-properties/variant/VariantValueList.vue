<script setup lang="ts">
import { computed, ref } from 'vue'

import type { VariantMutationResult } from '@kalka/core/editor'
import { usePanelMessages } from '@kalka/vue'

import DraftField from '@/components/properties/fields/DraftField.vue'
import ReorderList from '@/components/properties/item-list/ReorderList.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/**
 * The values a variant property can take, in their order. Removing a value that variants still
 * have first asks which other value those variants move to.
 */
const { add, disabled, property, remove, rename, reorder } = defineProps<{
  property: { name: string; values: string[]; used: string[] }
  disabled?: boolean
  add: (value: string) => boolean | undefined
  rename: (value: string, next: string) => boolean | undefined
  reorder: (values: string[]) => boolean | undefined
  /** `heir` is the value the variants that still have this one move to. */
  remove: (value: string, heir?: string) => VariantMutationResult | undefined
}>()
const panels = usePanelMessages()

/** The value being removed while its heir is chosen, and whether the last choice clashed. */
const leaving = ref<{ value: string; clash: boolean } | null>(null)
const rows = computed(() => property.values.map((value) => ({ id: value })))

const heirs = (value: string) =>
  property.values.flatMap((other) => (other === value ? [] : [{ value: other, label: other }]))

function move(value: string, index: number) {
  const others = property.values.filter((other) => other !== value)
  reorder([...others.slice(0, index), value, ...others.slice(index)])
}

function acceptRename(value: string, entry: string) {
  const next = entry.trim()
  if (next && next !== value) rename(value, next)
  // A renamed value is a new row; this one always goes back to what is stored.
  return false
}

/** The empty last field empties again once its value is in. */
function acceptNew(entry: string) {
  const value = entry.trim()
  return !value || !add(value)
}

function takeOut(value: string) {
  if (property.used.includes(value)) leaving.value = { value, clash: false }
  else remove(value)
}

function handOver(value: string, heir: string) {
  const outcome = remove(value, heir)?.kind
  leaving.value = outcome === 'changed' ? null : { value, clash: outcome === 'conflict' }
}
</script>

<template>
  <div :data-variant-values="property.name" class="flex flex-col gap-1">
    <ReorderList
      v-slot="{ item: { id: value } }"
      spaced
      row-class="group/value flex flex-col gap-1"
      :items="rows"
      @move="move"
    >
      <div class="flex items-center gap-1">
        <icon-hugeicons-grip-vertical
          aria-hidden="true"
          class="size-3.5 shrink-0 cursor-grab text-muted opacity-0 group-hover/value:opacity-100"
        />
        <DraftField
          :value="value"
          :label="`${property.name}: ${value}`"
          :disabled="disabled"
          :accept="(entry) => acceptRename(value, entry)"
        />
        <IconButton
          :disabled="disabled || rows.length < 2"
          :label="panels.removeVariantValue({ value })"
          @click="takeOut(value)"
        >
          <icon-hugeicons-minus class="size-3.5" />
        </IconButton>
      </div>
      <div v-if="leaving?.value === value" class="flex flex-col gap-1 pl-5">
        <span class="text-[11px] text-muted">{{ panels.moveVariantsTo({ value }) }}</span>
        <AppSelect
          model-value=""
          :label="panels.moveVariantsTo({ value })"
          :options="heirs(value)"
          @update:model-value="(heir) => handOver(value, heir)"
        />
        <span v-if="leaving.clash" role="alert" class="text-[11px] text-issue-warning">
          {{ panels.duplicateVariantValues }}
        </span>
      </div>
    </ReorderList>
    <!-- As wide as the fields above, between a grip and a remove button. -->
    <div class="flex pr-7 pl-[18px]">
      <DraftField
        value=""
        :accept="acceptNew"
        :disabled="disabled"
        :label="panels.addVariantValue"
        :placeholder="panels.addVariantValue"
      />
    </div>
  </div>
</template>
