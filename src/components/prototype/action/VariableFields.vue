<script setup lang="ts">
import { computed } from 'vue'

import type { PrototypeSetVariableAction } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import AppSelect from '@/components/ui/select/AppSelect.vue'

import ExpressionField from './ExpressionField.vue'
import { useActionTargets } from './targets'

/** Set variable: the variable, and the expression whose value it takes. */
const { action } = defineProps<{ action: PrototypeSetVariableAction }>()
const emit = defineEmits<{ update: [action: PrototypeSetVariableAction] }>()
const m = usePrototypeMessages()
const { variables } = useActionTargets()

const options = computed(() => variables.value.map(({ id, name }) => ({ value: id, label: name })))
</script>

<template>
  <AppSelect
    data-property="prototype-variable"
    :label="m.variable"
    :placeholder="m.none"
    :options="options"
    :model-value="action.variableId ?? ''"
    @update:model-value="emit('update', { ...action, variableId: $event || null })"
  />
  <ExpressionField
    :label="m.value"
    :placeholder="m.valuePlaceholder"
    :expression="action.value"
    @update="emit('update', { ...action, value: $event })"
  />
</template>
