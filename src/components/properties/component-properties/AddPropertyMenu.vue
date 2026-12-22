<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'
import IconComponent from '~icons/hugeicons/component'

import type { ComponentPropertyType } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuAction, MenuActionGroup } from '@/components/properties/panel/actions'
import IconButton from '@/components/ui/button/IconButton.vue'

import PropertyTypeIcon from './PropertyTypeIcon.vue'

/** The Properties section's +: every kind of property the component can get. */
const { disabled, nested, variants } = defineProps<{
  disabled?: boolean
  /** Whether variant properties can be added, which only a set has. */
  variants: boolean
  /** Whether there are nested instances to expose. */
  nested: boolean
}>()
const emit = defineEmits<{
  add: [type: ComponentPropertyType, name: string]
  exposeNested: []
}>()
const { panels } = useI18n()

const KINDS = [
  ['TEXT', 'componentPropertyText'],
  ['BOOLEAN', 'componentPropertyBoolean'],
  ['INSTANCE_SWAP', 'componentPropertySwap'],
  ['VARIANT', 'componentPropertyVariant']
] as const

const kindOf = (id: string) => KINDS.find(([type]) => type === id)?.[0]

/** The card of nested instances waits for the menu to close and hand focus back. */
let nestedAsked = false
function afterClose(event: Event) {
  if (!nestedAsked) return
  nestedAsked = false
  event.preventDefault()
  emit('exposeNested')
}

const groups = computed((): MenuActionGroup[] => {
  const kinds = KINDS.filter(([type]) => variants || type !== 'VARIANT')
  const actions = kinds.map(([type, message]): MenuAction => {
    const label = panels.value[message]
    return { id: type, label, run: () => emit('add', type, label) }
  })
  if (!nested) return [{ actions }]
  const expose: MenuAction = {
    id: 'nested',
    icon: IconComponent,
    label: `${panels.value.nestedInstances}…`,
    run: () => {
      nestedAsked = true
    }
  }
  return [{ actions }, { actions: [expose] }]
})
</script>

<template>
  <ActionMenu :groups="groups" width="min-w-44" @close-auto-focus="afterClose">
    <DropdownMenuTrigger as-child>
      <IconButton
        data-property="create-property"
        :disabled="disabled"
        :label="panels.createComponentProperty"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <template #icon="{ action }">
      <PropertyTypeIcon v-if="kindOf(action.id)" :kind="kindOf(action.id) ?? 'TEXT'" />
      <component :is="action.icon" v-else class="size-3 text-muted" />
    </template>
  </ActionMenu>
</template>
