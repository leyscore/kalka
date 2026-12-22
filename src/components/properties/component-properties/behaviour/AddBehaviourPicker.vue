<script setup lang="ts">
import { computed } from 'vue'

import { BEHAVIOUR_KINDS, type BehaviourKind } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppPicker from '@/components/ui/select/AppPicker.vue'

import { useBehaviourLabels } from './labels'

/** The section's +, listing the controls a component can act as. */
const emit = defineEmits<{ add: [kind: BehaviourKind] }>()
const { common, panels } = useI18n()
const labels = useBehaviourLabels()

const kinds = computed(() =>
  BEHAVIOUR_KINDS.map((value) => ({ value, ...labels.value.kind(value) }))
)

function pick(picked: string) {
  for (const { value } of kinds.value) if (value === picked) emit('add', value)
}
</script>

<template>
  <AppPicker
    :close-label="common.close"
    :empty-label="panels.noBehavioursFound"
    :heading="panels.addBehaviour"
    :items="kinds"
    :search-placeholder="panels.searchBehaviours"
    @select="pick"
  >
    <template #leading>
      <icon-hugeicons-mouse-pointer-click class="size-3.5 text-component" />
    </template>
    <template #trigger>
      <IconButton data-property="add-behaviour" :label="panels.addBehaviour">
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>
  </AppPicker>
</template>
