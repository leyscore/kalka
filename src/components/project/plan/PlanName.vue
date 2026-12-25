<script setup lang="ts">
import { ref } from 'vue'

import ProjectText from '@/components/project/ProjectText.vue'

/**
 * The name of a page or a section, edited in place. Emptied for a moment, it keeps its last name;
 * left empty, it says so with `clear`.
 */
const { value, label } = defineProps<{ value: string; label: string }>()
const emit = defineEmits<{ rename: [name: string]; clear: [] }>()
const empty = ref(false)

function commit(name: string): void {
  empty.value = !name.trim()
  if (!empty.value && name.trim() !== value) emit('rename', name.trim())
}
</script>

<template>
  <ProjectText
    :value="value"
    :label="label"
    single
    @commit="commit"
    @done="empty && emit('clear')"
  />
</template>
