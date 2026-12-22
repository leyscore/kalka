<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import type { ElementState } from '@kalka/scene-graph'
import { useStateMessages } from '@kalka/vue'

import { propertyName } from '@/app/editor/page-states/names'
import {
  offeredProperties,
  typedProperty,
  type NamedProperty
} from '@/app/editor/page-states/properties'
import DraftField from '@/components/properties/fields/DraftField.vue'
import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { pageStates } from '@/theme/panel/page-states'

import StateValue from './StateValue.vue'

/** One state of a layer, which opens the properties the layer has in it. */
const { name, open, state } = defineProps<{ state: ElementState; name: string; open: boolean }>()
const emit = defineEmits<{
  toggle: []
  remove: []
  draft: [property: string, value: string]
  change: [property: string, value: string | null]
  /** A property chosen in the menu, whose first value the layer gives. */
  start: [property: NamedProperty]
}>()

const texts = useStateMessages()
const theme = pageStates()

const typing = ref(false)
const offers = computed(() => [
  {
    actions: offeredProperties(
      state,
      state.values.map((value) => value.name)
    ).map((property) => ({
      id: `state-add-${property}`,
      label: propertyName(property, texts.value),
      run: () => emit('start', property)
    }))
  },
  {
    actions: [
      {
        id: 'state-add-other',
        label: texts.value.otherProperty,
        run: () => (typing.value = true)
      }
    ]
  }
])

function acceptTyped(entry: string): boolean {
  const typed = typedProperty(entry)
  if (!typed) return false
  typing.value = false
  emit('change', typed.name, typed.value)
  return true
}
</script>

<template>
  <div data-slot="page-state">
    <div :class="theme.head()">
      <button
        type="button"
        class="group/toggle"
        :class="theme.toggle()"
        :aria-expanded="open"
        data-test-id="state-toggle"
        @click="emit('toggle')"
      >
        <icon-hugeicons-chevron-right :class="theme.chevron()" aria-hidden="true" />
        <span :class="theme.name()">{{ name }}</span>
      </button>
      <IconButton
        :label="texts.remove({ name })"
        :class="theme.remove()"
        data-test-id="state-remove"
        @click="emit('remove')"
      >
        <icon-hugeicons-minus class="size-3.5" />
      </IconButton>
    </div>
    <div v-if="open" :class="theme.body()">
      <StateValue
        v-for="value in state.values"
        :key="`${state.key} ${value.name}`"
        :name="value.name"
        :value="value.value"
        :required="state.pseudo !== null && value.name === 'content'"
        @draft="emit('draft', value.name, $event)"
        @change="emit('change', value.name, $event)"
        @remove="emit('change', value.name, null)"
      />
      <p v-if="state.values.length === 0" :class="theme.note()">{{ texts.choose }}</p>
      <DraftField
        v-if="typing"
        value=""
        autofocus
        class="font-mono"
        placeholder="letter-spacing: 1px"
        :label="texts.otherProperty"
        :accept="acceptTyped"
      />
      <ActionMenu align="start" width="min-w-48" :groups="offers">
        <DropdownMenuTrigger as-child>
          <button type="button" :class="theme.add()" data-test-id="state-add-property">
            <icon-hugeicons-plus class="size-3" />
            {{ texts.addProperty }}
          </button>
        </DropdownMenuTrigger>
      </ActionMenu>
      <p v-if="state.others > 0" :class="theme.note()">{{ texts.shared(state.others) }}</p>
    </div>
  </div>
</template>
