<script setup lang="ts">
import { onMounted, ref, useId, useTemplateRef } from 'vue'
import type { MarkdownComponentProps } from 'vue-stream-markdown'

/** The box of a task in a list, named by the line it stands on. */
const { node: _node } = defineProps<MarkdownComponentProps>()

const box = useTemplateRef('box')
const lineId = useId()
const labelledBy = ref<string>()

// The renderer hands over the box alone, so its line is only known once drawn.
onMounted(() => {
  const line = box.value?.parentElement
  if (!line) return
  line.id ||= lineId
  labelledBy.value = line.id
})
</script>

<template>
  <input
    ref="box"
    data-stream-markdown="input"
    class="mr-2 align-middle"
    :aria-labelledby="labelledBy"
  />
</template>
