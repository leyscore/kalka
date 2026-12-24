<script setup lang="ts">
import type { SceneNode } from '@kalka/scene-graph'

import { isPageDivider } from '#vue/primitives/PageList/divider'
import { usePageList } from '#vue/primitives/PageList/usePageList'

const { dividerPattern } = defineProps<{ dividerPattern?: RegExp }>()
const emit = defineEmits<{
  (event: 'add'): void
  (event: 'switch' | 'duplicate' | 'delete', pageId: string): void
  (event: 'rename', pageId: string, name: string): void
  (event: 'move', pageId: string, index: number): void
}>()

const list = usePageList()
const { pages, currentPageId } = list

const isDivider = (page: Pick<SceneNode, 'name' | 'childIds'>) =>
  isPageDivider(page, dividerPattern)

// Each edit is reported once the document has it.
const actions = {
  add() {
    list.addPage()
    emit('add')
  },
  switch(pageId: string) {
    list.switchPage(pageId)
    emit('switch', pageId)
  },
  rename(pageId: string, name: string) {
    list.renamePage(pageId, name)
    emit('rename', pageId, name)
  },
  delete(pageId: string) {
    list.deletePage(pageId)
    emit('delete', pageId)
  },
  duplicate(pageId: string) {
    list.duplicatePage(pageId)
    emit('duplicate', pageId)
  },
  move(pageId: string, index: number) {
    list.movePage(pageId, index)
    emit('move', pageId, index)
  }
}
</script>

<template>
  <slot v-bind="{ pages, currentPageId, isDivider, actions }" />
</template>
