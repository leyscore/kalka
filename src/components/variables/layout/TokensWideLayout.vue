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
import TokenBulkInspector from '@/components/variables/inspector/TokenBulkInspector.vue'
import TokenInspector from '@/components/variables/inspector/TokenInspector.vue'
import TokenHeading from '@/components/variables/layout/TokenHeading.vue'
import TokenOutput from '@/components/variables/layout/TokenOutput.vue'
import TokenSidebar from '@/components/variables/layout/TokenSidebar.vue'
import TokenList from '@/components/variables/list/TokenList.vue'
import TokenAddMenu from '@/components/variables/menu/TokenAddMenu.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import { swapTransition } from '@/theme/motion/styles'
import theme from '@/theme/tokens/panel'

/**
 * The list under the name of its collection, with an inspector beside it once a variable is
 * selected and the stylesheet below while the code shows. Collections are tabs, until there is
 * room for the sidebar, which lists their groups too.
 */
const { collection, sidebar, page } = defineProps<{
  collection: VariableCollection
  sidebar: boolean
  page: boolean
}>()
const emit = defineEmits<{
  copy: [format: TokenStylesheetFormat]
  export: []
  import: []
  close: []
}>()

const { variables: messages } = useI18n()
const panel = useTokensPanel()
const { collections, collectionId, editedRow, editedTogether, codeShown, sidebarFolded } = panel
const classes = slotClasses(tv(theme)())
</script>

<template>
  <div :class="classes.body">
    <TokenSidebar
      v-if="sidebar && !sidebarFolded"
      :page="page"
      @close="emit('close')"
      @import="emit('import')"
    />
    <div :class="classes.main">
      <div v-if="!sidebar" :class="classes.tabs">
        <AppTabsRoot v-model="collectionId" class="min-w-0 flex-1">
          <AppTabsList :label="messages.collection">
            <AppTabsTrigger
              v-for="{ id, name } in collections"
              :key="id"
              :value="id"
              data-test-id="variables-collection-tab"
              @click="panel.showCollection"
            >
              {{ name }}
            </AppTabsTrigger>
          </AppTabsList>
        </AppTabsRoot>
        <IconButton
          size="sm"
          :label="messages.createCollection"
          data-test-id="variables-add-collection"
          @click="panel.addCollection()"
        >
          <icon-hugeicons-folder-plus class="size-4" />
        </IconButton>
        <IconButton
          size="sm"
          :label="messages.importDesignTokens"
          data-test-id="variables-import-tokens"
          @click="emit('import')"
        >
          <icon-hugeicons-file-input class="size-4" />
        </IconButton>
      </div>
      <TokenHeading :collection="collection"><slot name="actions" /></TokenHeading>
      <TokenList :collection="collection">
        <template #footer><TokenAddMenu labelled /></template>
      </TokenList>
      <TokenOutput
        v-if="codeShown"
        :collection="collection"
        @copy="emit('copy', $event)"
        @export="emit('export')"
      />
    </div>
    <!-- Fades from one kind of inspector to another; from token to token it stays in place. -->
    <Transition v-bind="swapTransition" mode="out-in">
      <TokenBulkInspector v-if="editedTogether" key="tokens" />
      <TokenInspector v-else-if="editedRow" key="token" :row="editedRow" :collection="collection" />
    </Transition>
  </div>
</template>
