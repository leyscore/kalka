<script setup lang="ts">
import { ref } from 'vue'

import { useCommonMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { instructionsPanel } from '@/theme/panel/instructions'

/** The name of a skill or a document about to be added, asked for in the list it goes in. */
const { label, example } = defineProps<{ label: string; example: string }>()
const emit = defineEmits<{ name: [name: string] }>()
const common = useCommonMessages()
const styles = instructionsPanel()
const typed = ref('')

function submit(): void {
  if (typed.value.trim()) emit('name', typed.value)
}
</script>

<template>
  <form :class="styles.form()" @submit.prevent="submit">
    <AppInput v-model="typed" tone="panel" autofocus :aria-label="label" :placeholder="example" />
    <AppButton type="submit" size="xs" variant="outline">{{ common.ok }}</AppButton>
  </form>
</template>
