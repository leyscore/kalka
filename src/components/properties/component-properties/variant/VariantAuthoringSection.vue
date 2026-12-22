<script setup lang="ts">
import { computed, ref } from 'vue'

import { usePanelMessages, useVariantAuthoring } from '@kalka/vue'

import DraftField from '@/components/properties/fields/DraftField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/** The value the selected variant has for each of its set's variant properties. */
const { definitions, diagnostics, setVariantValue, variant } = useVariantAuthoring()
const panels = usePanelMessages()

/** Variants the last refused change would have made alike. */
const refused = ref<string[]>([])
const clashes = computed(() => {
  const alike = [refused.value, ...diagnostics.value.map((conflict) => conflict.componentIds)]
  return alike.some((ids) => ids.some((id) => id === variant.value?.id))
})

const fields = computed(() => {
  const selected = variant.value
  if (!selected) return []
  return definitions.value.map(({ id, name, values }) => ({
    id,
    // A field left blank on one variant starts afresh on the next.
    key: `${selected.id}/${id}`,
    name,
    value: selected.componentPropertyValues[name] ?? values.at(0) ?? ''
  }))
})

function accept(propertyId: string, entry: string) {
  const value = entry.trim()
  if (!value) return true
  const outcome = setVariantValue(propertyId, value)
  refused.value = outcome.kind === 'conflict' ? outcome.componentIds : []
  return outcome.kind !== 'conflict' && outcome.kind !== 'invalid'
}
</script>

<template>
  <PanelSection v-if="fields.length" :label="panels.variants">
    <div class="flex flex-col gap-1.5">
      <PanelFieldGroup v-for="{ id, key, name, value } in fields" :key="key" :label="name">
        <DraftField
          leave-on-enter
          :accept="(entry) => accept(id, entry)"
          :data-property="id"
          :label="name"
          :state="clashes ? 'invalid' : 'idle'"
          :value="value"
        />
      </PanelFieldGroup>
      <p
        v-if="clashes"
        class="rounded bg-error-bg px-2 py-1.5 text-[10px] leading-4 text-error"
        role="alert"
      >
        {{ `${panels.duplicateVariantValues}. ${panels.variantConflictHelp}.` }}
      </p>
    </div>
  </PanelSection>
</template>
