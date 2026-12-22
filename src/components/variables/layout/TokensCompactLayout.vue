<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { TokenStylesheetFormat } from '@kalka/dom-css/export'
import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { slotClasses } from '@/components/ui/styles'
import CollectionInspector from '@/components/variables/inspector/CollectionInspector.vue'
import TokenBulkInspector from '@/components/variables/inspector/TokenBulkInspector.vue'
import TokenInspector from '@/components/variables/inspector/TokenInspector.vue'
import TokenOutput from '@/components/variables/layout/TokenOutput.vue'
import TokenSearch from '@/components/variables/layout/TokenSearch.vue'
import TokenList from '@/components/variables/list/TokenList.vue'
import TokenAddMenu from '@/components/variables/menu/TokenAddMenu.vue'
import TokenTypeFilter from '@/components/variables/menu/TokenTypeFilter.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import theme from '@/theme/tokens/panel'

/** One thing at a time: the list, or what was opened from it, with a button back. */
const { collection } = defineProps<{ collection: VariableCollection }>()
const emit = defineEmits<{ copy: [format: TokenStylesheetFormat]; export: []; import: [] }>()

const { variables: messages, common } = useI18n()
const {
  collections,
  collectionId,
  shownModeId,
  detail,
  detailOpen,
  editedRow,
  open,
  close,
  addCollection
} = useTokensPanel()
const classes = slotClasses(tv(theme)())

const collectionOptions = computed(() =>
  collections.value.map(({ id, name }) => ({ value: id, label: name }))
)
const modeOptions = computed(() =>
  collection.modes.map(({ modeId, name }) => ({ value: modeId, label: name }))
)
</script>

<template>
  <PanelDrillIn :open="detailOpen" :back="common.back" :parent="collection.name" @back="close">
    <template #actions><slot name="actions" /></template>
    <template #detail>
      <TokenInspector
        v-if="detail?.view === 'token' && editedRow"
        layout="full"
        :row="editedRow"
        :collection="collection"
      />
      <TokenBulkInspector v-else-if="detail?.view === 'tokens'" layout="full" />
      <CollectionInspector v-else-if="detail?.view === 'collection'" :collection="collection" />
      <TokenOutput
        v-else
        layout="full"
        :collection="collection"
        @copy="emit('copy', $event)"
        @export="emit('export')"
      />
    </template>

    <div :class="classes.compactBar">
      <div class="flex items-center gap-1">
        <AppSelect
          v-model="collectionId"
          :label="messages.collection"
          :options="collectionOptions"
          :ui="{ trigger: 'min-w-0 flex-1' }"
        />
        <TokenAddMenu />
        <IconButton
          size="sm"
          :label="messages.createCollection"
          data-test-id="variables-add-collection"
          @click="addCollection()"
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
        <slot name="actions" />
      </div>
      <div class="flex items-center gap-2">
        <TokenSearch class="min-w-0 flex-1" />
        <AppSelect
          v-if="modeOptions.length > 1"
          v-model="shownModeId"
          :label="messages.mode"
          :options="modeOptions"
          :ui="{ trigger: 'w-28 shrink-0' }"
        />
        <TokenTypeFilter />
        <IconButton
          :label="messages.collectionSettings"
          data-test-id="variables-collection-settings"
          @click="open({ view: 'collection' })"
        >
          <icon-hugeicons-settings-02 class="size-4" />
        </IconButton>
        <IconButton :label="messages.stylesheet" @click="open({ view: 'stylesheet' })">
          <icon-hugeicons-braces class="size-4" />
        </IconButton>
      </div>
    </div>
    <TokenList :collection="collection" :only="shownModeId" />
  </PanelDrillIn>
</template>
