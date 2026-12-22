<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

/** Under the variables, a button that turns into a field to name a new one made from the value. */
const { defaultName } = defineProps<{
  /** What the button says, then the form's own button. */
  label: string
  submitLabel: string
  placeholder: string
  /** The name offered, selected, when the form opens. */
  defaultName: string
  classes: { readonly createForm: string; readonly createInput: string }
}>()
const emit = defineEmits<{ start: []; create: [name: string] }>()

const naming = ref(false)
const typed = ref('')
const name = computed(() => typed.value.trim())
const field = useTemplateRef<HTMLInputElement>('field')

async function start() {
  emit('start')
  typed.value = defaultName
  naming.value = true
  await nextTick()
  field.value?.focus()
  field.value?.select()
}

function submit() {
  if (name.value) emit('create', name.value)
}
</script>

<template>
  <form
    v-if="naming"
    data-slot="createForm"
    :class="classes.createForm"
    @keydown.esc.prevent.stop="naming = false"
    @submit.prevent="submit"
  >
    <input
      ref="field"
      v-model="typed"
      data-slot="createInput"
      :class="classes.createInput"
      :placeholder="placeholder"
    />
    <AppButton :disabled="!name" type="submit" variant="soft" size="xs" data-slot="createSubmit">
      {{ submitLabel }}
    </AppButton>
  </form>
  <AppButton v-else size="xs" data-slot="action" class="w-full justify-start" @click="start">
    <template #leading><icon-hugeicons-plus class="size-3" /></template>
    <span class="min-w-0 flex-1 truncate text-left">{{ label }}</span>
  </AppButton>
</template>
