<script setup lang="ts">
import { tv } from 'tailwind-variants'
import type { Component } from 'vue'
import BackIcon from '~icons/hugeicons/arrow-left-01'
import ImportIcon from '~icons/hugeicons/file-input'
import EmptyIcon from '~icons/hugeicons/folder-01'

import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import ShellSidebarToggle from '@/components/shell/ShellSidebarToggle.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import TokenSidebarItem from '@/components/variables/layout/TokenSidebarItem.vue'
import { TOKEN_TYPES } from '@/components/variables/token-types'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import { tokensSidebar } from '@/theme/tokens/panel'

/**
 * Where a wide panel is navigated: the document's collections, with the groups of the open one
 * under it. In a page it starts with the way back to the design, and
 * what folds it.
 */
const { page } = defineProps<{ page: boolean }>()
const emit = defineEmits<{ close: []; import: [] }>()

const { variables: messages } = useI18n()
const { editor, collections, collectionId, filter, sidebarFolded, addCollection, close } =
  useTokensPanel()
const { group, tree } = filter
const classes = slotClasses(tv(tokensSidebar)())

/** A collection wears the icon of what it starts with. */
function iconOf({ variableIds }: VariableCollection): Component {
  const first = variableIds.length > 0 ? editor.getVariable(variableIds[0]) : undefined
  return first ? TOKEN_TYPES[first.type].icon : EmptyIcon
}

/** All of a collection, with nothing of it selected. */
function openCollection(id: string) {
  collectionId.value = id
  group.value = null
  close()
}
</script>

<template>
  <nav :class="classes.root" :aria-label="messages.collections" data-test-id="tokens-sidebar">
    <div v-if="page" :class="classes.header">
      <div class="min-w-0 flex-1">
        <TokenSidebarItem
          :label="messages.backToDesign"
          :icon="BackIcon"
          data-test-id="variables-page-back"
          @click="emit('close')"
        />
      </div>
      <ShellSidebarToggle
        :collapsed="false"
        data-test-id="variables-sidebar-toggle"
        @toggle="sidebarFolded = true"
      />
    </div>
    <div :class="classes.heading">
      <h3>{{ messages.collections }}</h3>
      <IconButton
        :label="messages.createCollection"
        data-test-id="variables-add-collection"
        @click="addCollection()"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </div>
    <template v-for="collection in collections" :key="collection.id">
      <TokenSidebarItem
        :label="collection.name"
        :icon="iconOf(collection)"
        :count="collection.variableIds.length"
        :active="collection.id === collectionId && group === null"
        data-test-id="variables-collection-tab"
        @click="openCollection(collection.id)"
      />
      <template v-if="collection.id === collectionId">
        <TokenSidebarItem
          v-for="{ path, ...entry } in tree"
          :key="path"
          v-bind="entry"
          :active="path === group"
          data-test-id="variables-group"
          @click="group = path"
        />
      </template>
    </template>
    <div :class="classes.footer">
      <TokenSidebarItem
        :label="messages.startFromFile"
        :icon="ImportIcon"
        data-test-id="variables-import-tokens"
        @click="emit('import')"
      />
    </div>
  </nav>
</template>
