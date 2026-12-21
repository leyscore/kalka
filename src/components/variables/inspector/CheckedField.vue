<script setup lang="ts">
import { computed, useId } from 'vue'

import AppInput from '@/components/ui/input/AppInput.vue'
import { useDraft } from '@/components/variables/inspector/useDraft'
import { useFieldClasses } from '@/components/variables/inspector/useFieldClasses'

/**
 * A labelled field for a name that CSS or HTML has rules for. What breaks them is marked while it
 * is typed, never written to the document, and keeps the keyboard on Enter to be corrected.
 */
defineOptions({ inheritAttrs: false })
const { label, stored, clean, valid, apply, prefix, hint, placeholder } = defineProps<{
  label: string
  stored: string
  /** The name in what was typed, or pasted. */
  clean: (text: string) => string
  /** Asked about anything but an empty name, which stands for the default. */
  valid: (name: string) => boolean
  apply: (name: string) => void
  /** Says what is wrong with a name that is not valid. */
  problem: string
  hint?: string
  /** Hides the hint while there is a problem to read. */
  briefHint?: boolean
  /** What every name starts with, shown in the field and not typed. */
  prefix?: string
  placeholder?: string
}>()

const classes = useFieldClasses()
const problemId = useId()
const { draft, save, leave } = useDraft<string | number>(
  () => stored,
  (typed) => {
    const name = clean(typed)
    if (accepts(name) && name !== stored) apply(name)
    return name
  }
)

function accepts(name: string) {
  return name === '' || valid(name)
}
const invalid = computed(() => !accepts(clean(String(draft.value))))
</script>

<template>
  <label :class="classes.field">
    <span :class="classes.label">{{ label }}</span>
    <AppInput
      v-bind="$attrs"
      v-model="draft"
      size="sm"
      :placeholder="placeholder"
      :state="invalid ? 'invalid' : 'idle'"
      :aria-invalid="invalid"
      :aria-describedby="invalid ? problemId : undefined"
      :ui="{ input: prefix ? 'font-mono pl-7' : 'font-mono' }"
      @change="save"
      @enter="invalid || leave($event)"
    >
      <template v-if="prefix" #leading>
        <span :class="classes.prefix">{{ prefix }}</span>
      </template>
    </AppInput>
    <p v-if="invalid" :id="problemId" :class="classes.problem" role="alert">{{ problem }}</p>
    <span v-if="hint && !(briefHint && invalid)" :class="classes.hint">{{ hint }}</span>
  </label>
</template>
