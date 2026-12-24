<script setup lang="ts">
import {
  ListboxContent,
  ListboxFilter,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxRoot
} from 'reka-ui'

import type { CommandPaletteItem, CommandPaletteProps } from './types'
import { useCommandPalette } from './useCommandPalette'

const { groups, resultLimit, labels, placeholder, ui } = defineProps<CommandPaletteProps>()
const emit = defineEmits<{ select: [item: CommandPaletteItem] }>()

const { searchTerm, selectedId, filteredGroups, isNested, navigateBack, select } =
  useCommandPalette(() => ({ groups, resultLimit }))

/** Reports a command that ran, which closes the host; opening a step keeps the palette there. */
function run(item: CommandPaletteItem) {
  if (select(item)) emit('select', item)
}

/** The option an item is in the list, which the keyboard and assistive technology reach. */
function optionOf(item: CommandPaletteItem) {
  const { id, disabled } = item
  return {
    value: id,
    disabled,
    'aria-disabled': disabled || undefined,
    class: ui?.item,
    onSelect: () => run(item)
  }
}

/** What an item says, and the part of the palette each text is. */
const wordsOf = ({ label, description }: CommandPaletteItem) => [
  { part: 'itemLabel' as const, text: label },
  { part: 'itemDescription' as const, text: description }
]

/** Backspace leaves a step once there is no search left to erase. */
function onBackspace() {
  if (!searchTerm.value) navigateBack()
}
</script>

<template>
  <ListboxRoot v-model="selectedId" :class="ui?.root" :data-searching="searchTerm ? '' : undefined">
    <div v-if="isNested" :class="ui?.back">
      <button type="button" @click="navigateBack">{{ labels.back }}</button>
    </div>

    <div :class="ui?.searchWrapper">
      <slot name="search-leading" />
      <ListboxFilter v-model="searchTerm" as-child>
        <input
          type="search"
          autocomplete="off"
          :value="searchTerm"
          :aria-label="labels.searchLabel"
          :placeholder="placeholder ?? labels.searchPlaceholder"
          :class="ui?.search"
          @keydown.backspace="onBackspace"
        />
      </ListboxFilter>
      <slot name="search-trailing" />
    </div>

    <ListboxContent :aria-label="labels.paletteLabel" :class="ui?.content">
      <slot v-if="filteredGroups.length === 0" name="empty" :search-term="searchTerm">
        {{ labels.empty }}
      </slot>
      <ListboxGroup v-for="{ id, label, items } in filteredGroups" :key="id" :class="ui?.group">
        <ListboxGroupLabel v-if="label" :class="ui?.label">{{ label }}</ListboxGroupLabel>
        <ListboxItem v-for="item in items" :key="item.id" v-bind="optionOf(item)">
          <span :class="ui?.itemIcon"><slot name="item-icon" :item /></span>
          <template v-for="{ text, part } in wordsOf(item)" :key="part">
            <span v-if="text" :class="ui?.[part]">{{ text }}</span>
          </template>
          <span v-if="item.shortcut" :class="ui?.shortcut">
            <kbd v-for="key in item.shortcut.keys" :key :class="ui?.key">{{ key }}</kbd>
          </span>
        </ListboxItem>
      </ListboxGroup>
    </ListboxContent>
  </ListboxRoot>
</template>
