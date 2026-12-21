<script setup lang="ts">
import {
  ListboxContent,
  ListboxFilter,
  ListboxGroup,
  ListboxGroupLabel,
  ListboxItem,
  ListboxRoot
} from 'reka-ui'

import type {
  CommandPaletteGroup,
  CommandPaletteItem,
  CommandPaletteLabels,
  CommandPaletteUI
} from './types'
import { useCommandPalette } from './useCommandPalette'

const { groups, labels, ui, placeholder, resultLimit } = defineProps<{
  groups: CommandPaletteGroup[]
  labels: CommandPaletteLabels
  ui?: CommandPaletteUI
  placeholder?: string
  resultLimit?: number
}>()
const emit = defineEmits<{ select: [item: CommandPaletteItem] }>()

const { searchTerm, selectedId, filteredGroups, isNested, navigateBack, select } =
  useCommandPalette(() => ({ groups, resultLimit }))

/** Reports a command that ran, which closes the host; opening a step keeps the palette there. */
function run(item: CommandPaletteItem) {
  if (select(item)) emit('select', item)
}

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
        <ListboxItem
          v-for="item in items"
          :key="item.id"
          :value="item.id"
          :disabled="item.disabled"
          :aria-disabled="item.disabled || undefined"
          :class="ui?.item"
          @select="run(item)"
        >
          <span :class="ui?.itemIcon"><slot name="item-icon" :item="item" /></span>
          <span :class="ui?.itemLabel">{{ item.label }}</span>
          <span v-if="item.description" :class="ui?.itemDescription">{{ item.description }}</span>
          <span v-if="item.shortcut" :class="ui?.shortcut">
            <kbd v-for="part in item.shortcut.keys" :key="part" :class="ui?.key">{{ part }}</kbd>
          </span>
        </ListboxItem>
      </ListboxGroup>
    </ListboxContent>
  </ListboxRoot>
</template>
