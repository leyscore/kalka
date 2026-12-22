<script setup lang="ts">
import { useId } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import type { AppButtonVariant } from '@/theme/button/button'

import AppInput from './AppInput.vue'

/**
 * One line to type and the button that sends it, which Enter does too. Attributes go to the
 * field; the button waits until something is typed. Why it was refused shows under the line.
 */
defineOptions({ inheritAttrs: false })
const { look = 'solid', problemClass = 'text-xs text-error' } = defineProps<{
  /** The word on the button. */
  action: string
  /** Why the last thing sent was refused. */
  problem?: string
  problemClass?: string
  look?: Extract<AppButtonVariant, 'solid' | 'soft'>
}>()
const emit = defineEmits<{ submit: [] }>()
const problemId = useId()
const text = defineModel<string>({ required: true })
</script>

<template>
  <div class="flex items-center gap-1.5">
    <AppInput
      v-bind="$attrs"
      v-model="text"
      class="min-w-0 flex-1"
      :state="problem ? 'invalid' : 'idle'"
      :aria-invalid="problem !== undefined"
      :aria-describedby="problem && problemId"
      @enter="emit('submit')"
    />
    <AppButton
      :color="look === 'solid' ? 'primary' : 'neutral'"
      :variant="look"
      :disabled="text.trim() === ''"
      @click="emit('submit')"
    >
      {{ action }}
    </AppButton>
  </div>
  <p v-if="problem" :id="problemId" role="alert" :class="problemClass">{{ problem }}</p>
</template>
