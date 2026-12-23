<script setup lang="ts">
import EffortList from '@/components/chat/models/EffortList.vue'
import { useAnswerers } from '@/components/chat/models/useAnswerers'
import { useEfforts } from '@/components/chat/models/useEfforts'

import ModelPicker from './ModelPicker.vue'

/** The model that designs and how hard it thinks, as in the chat: a coding agent's models too. */
const { label } = defineProps<{ label: string }>()
const { answerers, choose, current, currentName } = useAnswerers()
const { effort, effortName, efforts } = useEfforts()
</script>

<template>
  <ModelPicker
    :label="label"
    :lines="answerers"
    :chosen="current?.key"
    :name="currentName"
    :detail="effort === 'default' ? undefined : effortName"
    @choose="choose"
  >
    <template v-if="efforts.length > 1" #beside>
      <EffortList v-model="effort" :efforts="efforts" />
    </template>
  </ModelPicker>
</template>
