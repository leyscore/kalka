<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuTrigger
} from 'reka-ui'
import { computed, useTemplateRef, watch } from 'vue'

import { useI18n, type useFlatReorderDrag, type useInlineRename } from '@kalka/vue'

import type { DesignIssueCounts } from '@/app/editor/design-check/issues'
import type { PagePresenceEntry } from '@/app/presence/registry'
import PageIssueBadge from '@/components/design-check/PageIssueBadge.vue'
import PagePresenceHover from '@/components/presence/PagePresenceHover.vue'
import PresenceMarkers from '@/components/presence/PresenceMarkers.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import { pageRow } from '@/theme/layers/pages'

/** A page of the document. The graph changes its pages in place, so the row is told their name. */
const { id, name, current, divider, removable, issues, reorder, edit } = defineProps<{
  id: string
  name: string
  current: boolean
  /** The page only draws a line between others. */
  divider: boolean
  /** A document keeps one page. */
  removable: boolean
  /** The people and agents at work on the page. */
  presence: PagePresenceEntry[]
  issues: DesignIssueCounts | null
  reorder: ReturnType<typeof useFlatReorderDrag>
  edit: ReturnType<typeof useInlineRename<string>>
}>()
const emit = defineEmits<{ open: []; duplicate: []; remove: [] }>()

const { pages: messages } = useI18n()
const classes = pageRow()
const menu = useMenuUI({ content: 'min-w-36', item: 'justify-start gap-2' })

const row = useTemplateRef<HTMLElement>('row')
watch(row, (element) => reorder.setupItem(element, () => ({ id })), { flush: 'post' })

const dragging = computed(() => reorder.draggingId.value === id)
/** The side of this page the dragged one would go to. */
const drop = computed(() => {
  if (reorder.instructionTargetId.value !== id) return undefined
  return reorder.instruction.value?.operation === 'reorder-before' ? 'before' : 'after'
})

const field = useTemplateRef<HTMLInputElement>('field')
watch(field, (input) => input && void edit.focusInput(input), { flush: 'post' })
const rename = () => edit.start(id, name)
</script>

<template>
  <ContextMenuRoot :modal="false">
    <ContextMenuTrigger as-child>
      <div
        ref="row"
        data-test-id="pages-row"
        :data-page-id="id"
        :data-active="current || undefined"
        :data-dragging="dragging || undefined"
        :data-drop-position="drop"
        :class="classes.root()"
      >
        <div
          v-if="drop"
          data-test-id="pages-drop-indicator"
          :data-side="drop"
          :class="classes.drop()"
        />
        <div v-if="edit.editingId.value === id" :class="classes.renaming()">
          <input
            ref="field"
            data-test-id="pages-item-input"
            :aria-label="messages.pageNameLabel"
            :class="classes.field()"
            :value="name"
            @blur="edit.commit(id, $event)"
            @keydown.stop="edit.onKeydown"
          />
        </div>
        <div
          v-else-if="divider"
          data-test-id="pages-divider"
          :class="classes.divider()"
          @dblclick="rename"
        >
          <div :class="classes.line()" />
        </div>
        <PagePresenceHover v-else :page-id="id">
          <button
            data-test-id="pages-item"
            data-slot="page-item"
            :aria-current="current ? 'page' : undefined"
            :class="classes.button()"
            @click="emit('open')"
            @dblclick="rename"
          >
            <span :class="classes.name()">{{ name }}</span>
            <span :class="classes.badges()">
              <PresenceMarkers :entries="presence" />
              <PageIssueBadge :counts="issues" />
            </span>
          </button>
        </PagePresenceHover>
      </div>
    </ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent :class="menu.content" :side-offset="2" align="start">
        <ContextMenuItem data-test-id="pages-context-rename" :class="menu.item" @select="rename">
          <icon-hugeicons-pencil :class="menu.icon" />
          <span>{{ messages.rename }}</span>
        </ContextMenuItem>
        <ContextMenuItem
          data-test-id="pages-context-duplicate"
          :class="menu.item"
          @select="emit('duplicate')"
        >
          <icon-hugeicons-copy-01 :class="menu.icon" />
          <span>{{ messages.duplicate }}</span>
        </ContextMenuItem>
        <ContextMenuItem
          data-test-id="pages-context-delete"
          :class="menu.item"
          :disabled="!removable"
          @select="emit('remove')"
        >
          <icon-hugeicons-delete-02 :class="menu.icon" />
          <span>{{ messages.delete }}</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
