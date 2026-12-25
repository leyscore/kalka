<script setup lang="ts">
import { computed } from 'vue'

import { useAppComponentsMessages } from '@kalka/vue'

import {
  CONTENT,
  type AppComponent,
  type ComponentProp,
  type PropValue,
  type PropValues
} from '@/app/app-components'
import DraftField from '@/components/properties/fields/DraftField.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { appComponent } from '@/theme/app-components/section'

/** What a component of the app is drawn with, name on the left and control on the right. */
const { component, values } = defineProps<{ component: AppComponent; values: PropValues }>()
const emit = defineEmits<{ set: [name: string, value: PropValue] }>()

const words = useAppComponentsMessages()
const classes = appComponent()

const content: ComponentProp = { name: CONTENT, kind: 'text', required: false }
const shown = computed(() => [
  ...component.props.filter(({ kind }) => kind !== 'other'),
  ...(component.holdsContent ? [content] : [])
])
const valueOf = (prop: ComponentProp) => values[prop.name] ?? prop.fallback
const options = (prop: ComponentProp) =>
  prop.kind === 'choice' ? prop.options.map((value) => ({ value, label: value })) : []

function accept({ name, kind }: ComponentProp, entry: string) {
  const value = kind === 'number' ? Number(entry) : entry
  if (typeof value === 'number' && !Number.isFinite(value)) return false
  if (value !== values[name]) emit('set', name, value)
  return true
}
</script>

<template>
  <div v-if="shown.length > 0" :class="classes.props()">
    <div v-for="prop in shown" :key="prop.name" :class="classes.prop()" :data-prop="prop.name">
      <span :class="classes.propName()">
        {{ prop.name === CONTENT ? words.content : prop.name }}
      </span>
      <AppSelect
        v-if="prop.kind === 'choice'"
        :label="prop.name"
        :model-value="String(valueOf(prop) ?? '')"
        :options="options(prop)"
        @update:model-value="(value) => emit('set', prop.name, value)"
      />
      <div v-else-if="prop.kind === 'flag'" class="flex">
        <AppSwitch
          :label="prop.name"
          :model-value="valueOf(prop) === true"
          @update:model-value="(on) => emit('set', prop.name, on)"
        />
      </div>
      <DraftField
        v-else
        :label="prop.name"
        :value="String(valueOf(prop) ?? '')"
        :accept="(entry) => accept(prop, entry)"
      />
    </div>
  </div>
</template>
