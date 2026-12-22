<script setup lang="ts">
import { tv } from 'tailwind-variants'

import type { TokenStylesheetFormat } from '@kalka/dom-css/export'
import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import AppTabsList from '@/components/ui/tabs/AppTabsList.vue'
import AppTabsRoot from '@/components/ui/tabs/AppTabsRoot.vue'
import AppTabsTrigger from '@/components/ui/tabs/AppTabsTrigger.vue'
import CollectionInspector from '@/components/variables/inspector/CollectionInspector.vue'
import TokenBulkInspector from '@/components/variables/inspector/TokenBulkInspector.vue'
import TokenInspector from '@/components/variables/inspector/TokenInspector.vue'
import TokenOutput from '@/components/variables/layout/TokenOutput.vue'
import TokenSearch from '@/components/variables/layout/TokenSearch.vue'
import TokenSidebar from '@/components/variables/layout/TokenSidebar.vue'
import TokenList from '@/components/variables/list/TokenList.vue'
import TokenAddMenu from '@/components/variables/menu/TokenAddMenu.vue'
import TokenTypeFilter from '@/components/variables/menu/TokenTypeFilter.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import { swapTransition } from '@/theme/motion/styles'
import theme from '@/theme/tokens/panel'

/**
 * The list with its inspector beside it and the stylesheet below. Collections are tabs, until
 * there is room for the sidebar, which lists their groups too.
 */
const { sidebar } = defineProps<{ collection: VariableCollection; sidebar: boolean }>()
const emit = defineEmits<{ copy: [format: TokenStylesheetFormat]; export: [] }>()

const { variables: messages } = useI18n()
const { collections, collectionId, editedRow, editedTogether, addCollection, showCollection } =
  useTokensPanel()
const classes = slotClasses(tv(theme)())
</script>

<template>
  <div :class="classes.toolbar">
    <span v-if="sidebar" class="flex-1" />
    <AppTabsRoot v-else v-model="collectionId" class="min-w-0 flex-1">
      <AppTabsList :label="messages.collection">
        <AppTabsTrigger
          v-for="{ id, name } in collections"
          :key="id"
          :value="id"
          data-test-id="variables-collection-tab"
          @click="showCollection"
        >
          {{ name }}
        </AppTabsTrigger>
      </AppTabsList>
    </AppTabsRoot>
    <TokenSearch class="w-40" />
    <TokenTypeFilter />
    <IconButton
      v-if="!sidebar"
      size="sm"
      :label="messages.createCollection"
      data-test-id="variables-add-collection"
      @click="addCollection()"
    >
      <icon-hugeicons-folder-plus class="size-4" />
    </IconButton>
    <TokenAddMenu :labelled="sidebar" />
    <slot name="actions" />
  </div>

  <div :class="classes.body">
    <TokenSidebar v-if="sidebar" />
    <TokenList :collection="collection" />
    <!-- Fades from one kind of inspector to another; from token to token it stays in place. -->
    <Transition v-bind="swapTransition" mode="out-in">
      <TokenBulkInspector v-if="editedTogether" key="tokens" />
      <TokenInspector v-else-if="editedRow" key="token" :row="editedRow" :collection="collection" />
      <CollectionInspector v-else key="collection" :collection="collection" />
    </Transition>
  </div>

  <TokenOutput :collection="collection" @copy="emit('copy', $event)" @export="emit('export')" />
</template>
