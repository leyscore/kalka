<script setup lang="ts">
import AppInput from '@/components/ui/input/AppInput.vue'
import { useDraft } from '@/components/variables/inspector/useDraft'
import { useFieldClasses } from '@/components/variables/inspector/useFieldClasses'

/** A field of an inspector that writes to the document once it is left, not at every key. */
const {
  stored,
  apply,
  required = false,
  type = 'text',
  placeholder,
  code = false,
  unit
} = defineProps<{
  stored: string
  /** Writes what was typed. False refuses it, which puts the stored text back. */
  apply: (text: string) => unknown
  /** A name: spaces around it are dropped, and it cannot be empty. */
  required?: boolean
  type?: 'text' | 'number'
  placeholder?: string
  /** Holds CSS. */
  code?: boolean
  unit?: string
}>()

const classes = useFieldClasses()
const { draft, save, leave } = useDraft<string | number>(
  () => stored,
  (typed) => {
    const text = required ? typed.trim() : typed
    const refused = (required && text === '') || (text !== stored && apply(text) === false)
    return refused || text === stored ? stored : undefined
  }
)
</script>

<template>
  <AppInput
    v-model="draft"
    size="sm"
    :type="type"
    :placeholder="placeholder"
    :ui="code ? { input: 'font-mono' } : undefined"
    @change="save"
    @enter="leave"
  >
    <template v-if="unit" #trailing>
      <span :class="classes.hint">{{ unit }}</span>
    </template>
  </AppInput>
</template>
