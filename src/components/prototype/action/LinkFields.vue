<script setup lang="ts">
import { ref } from 'vue'

import type { PrototypeAction } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import AppInput from '@/components/ui/input/AppInput.vue'
import AppCheckRow from '@/components/ui/toggle/AppCheckRow.vue'

/** Open link: the address, and whether it opens in a new tab. */
type LinkAction = Extract<PrototypeAction, { type: 'URL' }>
const { action } = defineProps<{ action: LinkAction }>()
const emit = defineEmits<{ update: [action: LinkAction] }>()
const m = usePrototypeMessages()

/** The address being typed; it reaches the document on change, so typing is one undo step. */
const typed = ref<string>()

function commit() {
  const url = typed.value?.trim()
  typed.value = undefined
  if (url !== undefined) emit('update', { ...action, url })
}
</script>

<template>
  <AppInput
    size="sm"
    type="url"
    placeholder="https://"
    data-property="prototype-url"
    :aria-label="m.url"
    :model-value="typed ?? action.url"
    @update:model-value="typed = String($event)"
    @change="commit"
  />
  <AppCheckRow
    :label="m.openInNewTab"
    :model-value="action.openInNewTab"
    @update:model-value="emit('update', { ...action, openInNewTab: $event })"
  />
</template>
