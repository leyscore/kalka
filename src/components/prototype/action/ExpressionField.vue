<script setup lang="ts">
import { computed, ref } from 'vue'

import {
  formatPrototypeExpression,
  parsePrototypeExpression,
  type PrototypeExpression
} from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import { useActionTargets } from './targets'

/**
 * A value or a condition typed as Figma's expression field takes it: `count + 1`,
 * `"Hi " + name`, `count >= 3 and not done`. Variables go by name (`{name}` for any name), and
 * `accent[Dark]` reads one in a mode of its collection; what does not parse stays in the field
 * with why, and is set only once it parses.
 */
const { expression } = defineProps<{
  expression: PrototypeExpression | null
  label: string
  placeholder: string
}>()
const emit = defineEmits<{ update: [expression: PrototypeExpression] }>()
const m = usePrototypeMessages()
const { variables, collections } = useActionTargets()

/** What is being typed, until it is set, and why it cannot be. */
const typed = ref<string>()
const problem = ref<string>()

function modesOf(variableId: string) {
  const owner = variables.value.find(({ id }) => id === variableId)?.collectionId
  return collections.value.find(({ id }) => id === owner)?.modes ?? []
}

const write = (value: PrototypeExpression) =>
  formatPrototypeExpression(
    value,
    (variableId) => variables.value.find(({ id }) => id === variableId)?.name ?? variableId,
    (variableId, mode) => modesOf(variableId).find(({ modeId }) => modeId === mode)?.name ?? mode
  )

const read = (text: string) =>
  parsePrototypeExpression(
    text,
    (variableName) => variables.value.find(({ name }) => name === variableName)?.id,
    (variableId, modeName) => modesOf(variableId).find(({ name }) => name === modeName)?.modeId
  )

const saved = computed(() => (expression ? write(expression) : ''))

/**
 * `name[Mode]` for each mode of the variables that have several, as Figma's expression field
 * offers them: it reads the variable in that mode, whatever mode the prototype shows.
 */
const lookups = computed(() =>
  variables.value.flatMap(({ id: variableId }) => {
    const modes = modesOf(variableId)
    if (modes.length < 2) return []
    return modes.map(({ modeId }) => {
      const text = write({ type: 'VARIABLE', variableId, modeId })
      return { value: text, label: text }
    })
  })
)

function settle() {
  typed.value = undefined
  problem.value = undefined
}

function commit() {
  const text = typed.value?.trim()
  if (text === undefined) return
  if (text === '' || text === saved.value) return settle()
  const result = read(text)
  if ('expression' in result) {
    settle()
    emit('update', result.expression)
  } else {
    problem.value =
      result.error === 'unknown'
        ? m.value.expressionUnknown({ name: result.name })
        : m.value.expressionSyntax
  }
}

function addLookup(lookup: string) {
  typed.value = `${typed.value ?? saved.value} ${lookup}`.trim()
  commit()
}
</script>

<template>
  <div class="flex flex-col gap-0.5">
    <AppInput
      size="sm"
      data-property="prototype-expression"
      :aria-label="label"
      :aria-invalid="problem ? 'true' : undefined"
      :placeholder="placeholder"
      :model-value="typed ?? saved"
      @update:model-value="typed = String($event)"
      @change="commit"
    />
    <AppSelect
      v-if="lookups.length > 0"
      model-value=""
      data-property="prototype-mode-lookup"
      :label="m.insertModeLookup"
      :placeholder="m.insertModeLookup"
      :options="lookups"
      @update:model-value="addLookup"
    />
    <p v-if="problem" role="alert" class="text-[11px] text-error">{{ problem }}</p>
  </div>
</template>
