<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import TokenSidebarItem from '@/components/variables/layout/TokenSidebarItem.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import { tokensSidebar } from '@/theme/tokens/panel'

/** Where a wide panel is navigated: the document's collections, then the groups of the open one. */
const { variables: messages } = useI18n()
const { collections, collectionId, filter, tokenCount, addCollection, showCollection } =
  useTokensPanel()
const { group, tree } = filter
const classes = slotClasses(tv(tokensSidebar)())

/** "All" leads the groups, which only show when there is one. */
const groups = computed(() =>
  tree.value.length === 0
    ? []
    : [{ path: null, label: messages.value.allVariables, count: tokenCount.value }, ...tree.value]
)

function openCollection(id: string) {
  collectionId.value = id
  showCollection()
}
</script>

<template>
  <nav :class="classes.root" :aria-label="messages.collections" data-test-id="tokens-sidebar">
    <section :class="classes.section">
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
      <TokenSidebarItem
        v-for="{ id, name, variableIds } in collections"
        :key="id"
        :label="name"
        :count="variableIds.length"
        :active="id === collectionId"
        data-test-id="variables-collection-tab"
        @click="openCollection(id)"
      />
    </section>

    <section v-if="groups.length > 0" :class="classes.section">
      <h3 :class="classes.heading">{{ messages.groups }}</h3>
      <TokenSidebarItem
        v-for="{ path, ...entry } in groups"
        :key="path ?? ''"
        v-bind="entry"
        :active="path === group"
        :data-test-id="path === null ? undefined : 'variables-group'"
        @click="group = path"
      />
    </section>
  </nav>
</template>
