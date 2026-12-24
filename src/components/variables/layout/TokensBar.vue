<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import TokensTrail from '@/components/variables/layout/TokensTrail.vue'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import { settingsShell } from '@/theme/settings/shell'
import theme from '@/theme/tokens/panel'

/** The bar over the page of variables, as over Settings: back and forth, and the path. It opens
 * the sidebar again once that is folded out of sight. */
const { sidebar } = defineProps<{
  /** Whether there is room for the sidebar, which has the way back while it shows. */
  sidebar: boolean
}>()
const emit = defineEmits<{ close: [] }>()

const { variables: messages, files } = useI18n()
const { collection, sidebarFolded } = useTokensPanel()
const classes = slotClasses(tv(theme)())
const path = settingsShell()
</script>

<template>
  <div :class="classes.bar">
    <IconButton
      v-if="sidebar && sidebarFolded && collection"
      :label="files.expandSidebar"
      aria-expanded="false"
      data-test-id="variables-sidebar-toggle"
      @click="sidebarFolded = false"
    >
      <icon-hugeicons-sidebar-left class="size-4" />
    </IconButton>
    <TokensTrail v-if="collection" />
    <div class="ml-2" :class="path.path()" data-test-id="variables-path">
      <icon-hugeicons-swatch-book :class="path.pathIcon()" aria-hidden="true" />
      <span>{{ messages.page }}</span>
      <template v-if="collection">
        <span aria-hidden="true">/</span>
        <span :class="path.pathPlace()" aria-current="page">{{ collection.name }}</span>
      </template>
    </div>
    <span class="flex-1" />
    <IconButton
      v-if="!sidebar || sidebarFolded || !collection"
      :label="messages.backToDesign"
      data-test-id="variables-page-close"
      @click="emit('close')"
    >
      <icon-hugeicons-cancel-01 class="size-4" />
    </IconButton>
  </div>
</template>
