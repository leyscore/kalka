<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import {
  isPageDivider,
  useFlatReorderDrag,
  useI18n,
  useInlineRename,
  usePageList
} from '@kalka/vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { presenceByPage } from '@/app/presence/registry'
import { appPreferences } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useGlide } from '@/components/ui/motion/useGlide'
import { pageList } from '@/theme/layers/pages'
import { glidePills } from '@/theme/motion/glide'

import PageRow from './PageRow.vue'

const { panels } = useI18n()
const { panel, header, title, addIcon, frame, viewport } = pageList()

const list = usePageList()
const { pages, currentPageId } = list
const edit = useInlineRename<string>(list.renamePage)
const reorder = useFlatReorderDrag({ items: () => pages.value, onMove: list.movePage })

const store = useActiveEditorStoreRef()
/** Who works on each page: people in the room and active agents. */
const presence = computed(() => store.value && presenceByPage(store.value))
/** Errors and warnings per page, following the View → Design issues toggle like the markers. */
const issues = computed(() =>
  appPreferences.value.designCheck.showOnCanvas
    ? store.value?.designCheck.pages.counts.value
    : undefined
)

// The current page's pill slides to the page chosen; a soft one follows the pointer.
const scroller = useTemplateRef<HTMLElement>('scroller')
const items = '[data-slot="page-item"]'
useGlide(scroller, { items, active: `${items}[aria-current="page"]`, pillClass: glidePills.active })
useGlide(scroller, { items, hover: true, pillClass: glidePills.hover })
</script>

<template>
  <div data-test-id="pages-panel" :class="panel()">
    <div :class="header()">
      <span data-test-id="pages-header" :class="title()">{{ panels.pages }}</span>
      <IconButton :label="panels.addPage" data-test-id="pages-add" @click="list.addPage()">
        <icon-hugeicons-plus :class="addIcon()" />
      </IconButton>
    </div>
    <div :class="frame()">
      <div ref="scroller" data-test-id="pages-scroll" :class="viewport()">
        <PageRow
          v-for="page in pages"
          :id="page.id"
          :key="page.id"
          :name="page.name"
          :current="page.id === currentPageId"
          :divider="isPageDivider(page)"
          :removable="pages.length > 1"
          :presence="presence?.get(page.id) ?? []"
          :issues="issues?.get(page.id) ?? null"
          :reorder
          :edit
          @open="list.switchPage(page.id)"
          @duplicate="list.duplicatePage(page.id)"
          @remove="list.deletePage(page.id)"
        />
      </div>
    </div>
  </div>
</template>
