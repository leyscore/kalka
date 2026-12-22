<script setup lang="ts">
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useFindMessages, useI18n } from '@kalka/vue'

import { openFind } from '@/app/editor/find/state'
import PagesPanel from '@/components/pages/PagesPanel.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { filePanel } from '@/theme/layers/panel'
import splitterTheme from '@/theme/splitter'

import LayerTree from './LayerTree.vue'

const { panels } = useI18n()
const findText = useFindMessages()
const { root, part, header, title, find } = filePanel()
const { handle, divider } = tv(splitterTheme)({ direction: 'vertical' })
</script>

<template>
  <SplitterGroup direction="vertical" auto-save-id="layers-layout" :class="root()">
    <SplitterPanel :default-size="22" :min-size="10" :max-size="60" :class="part()">
      <PagesPanel />
    </SplitterPanel>
    <SplitterResizeHandle :class="handle()">
      <div :class="divider({ class: 'inset-x-3 bg-hairline' })" />
    </SplitterResizeHandle>
    <SplitterPanel :default-size="78" :min-size="20" :class="part()">
      <header :class="header()">
        <span data-test-id="layers-header" :class="title()">{{ panels.layers }}</span>
        <IconButton :label="findText.title" data-test-id="layers-find" @click="openFind">
          <icon-hugeicons-search-01 :class="find()" />
        </IconButton>
      </header>
      <LayerTree data-test-id="layers-tree" />
    </SplitterPanel>
  </SplitterGroup>
</template>
