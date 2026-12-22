<script setup lang="ts">
import { computed } from 'vue'

import { INTERACTION_STATES, type InteractionState } from '@kalka/scene-graph'
import { useI18n, type BehaviourStatesControl } from '@kalka/vue'

import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppPickerField from '@/components/ui/select/AppPickerField.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import BehaviourBindingField from './BehaviourBindingField.vue'
import { useBehaviourLabels } from './labels'
import type { BehaviourEdits } from './rows'

/**
 * How the control looks when hovered, pressed and so on: the variant property that draws it,
 * and its value for each state. States set to None look like the default.
 */
const { edits, states } = defineProps<{ states: BehaviourStatesControl; edits: BehaviourEdits }>()
const { common, panels } = useI18n()
const labels = useBehaviourLabels()

/** The None entry: a list cannot hold an empty value, and no variant value is a number. */
const NONE = -1

const properties = computed(() =>
  states.options.map(({ id, name }) => ({ label: name, value: id }))
)
const looks = computed((): { label: string; value: string | number }[] => {
  const drawnBy = states.options.find(({ id }) => id === states.propertyId)
  const values = drawnBy?.values.map((value) => ({ label: value, value })) ?? []
  return [{ label: panels.value.behaviourStateUnset, value: NONE }, ...values]
})
const fields = computed(() =>
  INTERACTION_STATES.map((state) => {
    const name = labels.value.state(state)
    return { state, name, label: panels.value.behaviourStateField({ state: name }) }
  })
)

function choose(state: InteractionState, look: string | number) {
  edits.mapState(state, look === NONE ? '' : String(look))
}
</script>

<template>
  <div data-property="behaviour-states" class="flex flex-col gap-1.5">
    <div class="text-[11px] text-muted">{{ panels.behaviourStates }}</div>
    <AppPickerField
      v-if="properties.length > 0"
      data-property="behaviour-states-property"
      :close-label="common.close"
      :empty-label="panels.noComponentProperties"
      :items="properties"
      :label="panels.behaviourStates"
      :model-value="states.propertyId ?? ''"
      :placeholder="panels.behaviourChooseProperty"
      :search-placeholder="panels.searchComponentProperties"
      @update:model-value="edits.bindStates"
    />
    <template v-else>
      <p class="text-[11px] leading-4 text-muted">{{ panels.behaviourStatesHint }}</p>
      <BehaviourBindingField
        data-property="behaviour-states-create"
        :create-label="panels.behaviourAddStates"
        :empty-label="panels.noComponentProperties"
        :label="panels.behaviourStates"
        :options="[]"
        :placeholder="panels.behaviourChooseProperty"
        :property-id="null"
        @create="edits.createStates()"
      />
    </template>
    <div v-if="states.propertyId" class="grid grid-cols-2 gap-x-1 gap-y-1.5">
      <PanelFieldGroup v-for="{ label, name, state } in fields" :key="state" :label="name">
        <AppSelect
          :data-property="`behaviour-state-${state}`"
          :label="label"
          :model-value="states.values[state] ?? NONE"
          :options="looks"
          @update:model-value="(look) => choose(state, look)"
        />
      </PanelFieldGroup>
    </div>
  </div>
</template>
