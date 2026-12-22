<script setup lang="ts">
import { computed } from 'vue'

import type { PrototypeSetVariableModeAction } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import AppSelect from '@/components/ui/select/AppSelect.vue'

import { useActionTargets } from './targets'

/** Set variable mode: a collection, and the mode it shows from then on. */
const { action } = defineProps<{ action: PrototypeSetVariableModeAction }>()
const emit = defineEmits<{ update: [action: PrototypeSetVariableModeAction] }>()
const m = usePrototypeMessages()
const { collections } = useActionTargets()

const options = computed(() =>
  collections.value.map(({ id, name }) => ({ value: id, label: name }))
)
const modesOf = (collectionId: string | null) =>
  collections.value.find(({ id }) => id === collectionId)?.modes ?? []
const modes = computed(() =>
  modesOf(action.collectionId).map(({ modeId, name }) => ({ value: modeId, label: name }))
)

/** Another collection starts on its first mode. */
function chooseCollection(collectionId: string) {
  const modeId = modesOf(collectionId).at(0)?.modeId ?? null
  emit('update', { ...action, collectionId: collectionId || null, modeId })
}
</script>

<template>
  <AppSelect
    data-property="prototype-collection"
    :label="m.collection"
    :placeholder="m.none"
    :options="options"
    :model-value="action.collectionId ?? ''"
    @update:model-value="chooseCollection"
  />
  <AppSelect
    data-property="prototype-mode"
    :label="m.mode"
    :placeholder="m.none"
    :options="modes"
    :model-value="action.modeId ?? ''"
    @update:model-value="emit('update', { ...action, modeId: $event || null })"
  />
</template>
