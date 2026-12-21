<script setup lang="ts">
import AppInput from '@/components/ui/input/AppInput.vue'

import { useCollabPanelContext } from './context'

/** The name others see in a room; the panel around it decides when to keep it. */
const { inputId } = defineProps<{ inputId: string }>()
const emit = defineEmits<{ enter: []; change: [] }>()

const panel = useCollabPanelContext()
</script>

<template>
  <label :for="inputId" class="mb-1 block text-xs text-muted">{{ panel.messages.yourName }}</label>
  <AppInput
    :id="inputId"
    v-model="panel.nameDraft"
    :placeholder="panel.state.localName"
    data-test-id="collab-name-input"
    @enter="emit('enter')"
    @change="emit('change')"
  />
</template>
