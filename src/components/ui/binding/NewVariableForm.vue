<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

/** Names a new variable, in place of the action that starts it. Escape gives up. */
const { defaultName, placeholder, submitLabel, fieldClass } = defineProps<{
  defaultName: string
  placeholder: string
  submitLabel: string
  fieldClass: string
}>()
const emit = defineEmits<{ create: [name: string]; cancel: [] }>()

const typed = ref(defaultName)
const name = computed(() => typed.value.trim())
const nameField = useTemplateRef<HTMLInputElement>('nameField')
onMounted(() => {
  nameField.value?.focus()
  nameField.value?.select()
})
</script>

<template>
  <form
    data-slot="createForm"
    @submit.prevent="name && emit('create', name)"
    @keydown.esc.prevent.stop="emit('cancel')"
  >
    <input
      ref="nameField"
      v-model="typed"
      data-slot="createInput"
      :class="fieldClass"
      :placeholder="placeholder"
    />
    <AppButton type="submit" size="xs" variant="soft" data-slot="createSubmit" :disabled="!name">
      {{ submitLabel }}
    </AppButton>
  </form>
</template>
