<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import IconDuplicate from '~icons/hugeicons/copy-01'
import IconDelete from '~icons/hugeicons/delete-02'
import IconRename from '~icons/hugeicons/pencil'

import { useI18n, type useFlatReorderDrag, type useInlineRename } from '@kalka/vue'

import type { DesignIssueCounts } from '@/app/editor/design-check/issue'
import type { PagePresenceEntry } from '@/app/presence/registry'
import PageIssueBadge from '@/components/design-check/PageIssueBadge.vue'
import MenuRows from '@/components/menu-rows/MenuRows.vue'
import type { MenuAction } from '@/components/menu-rows/rows'
import PagePresenceHover from '@/components/presence/PagePresenceHover.vue'
import PresenceMarkers from '@/components/presence/PresenceMarkers.vue'
import PointerMenu from '@/components/ui/menu/PointerMenu.vue'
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

const actions = computed((): MenuAction[] => {
  const { rename: renameLabel, duplicate, delete: deleteLabel } = messages.value
  return [
    { id: 'pages-context-rename', label: renameLabel, icon: IconRename, run: rename },
    {
      id: 'pages-context-duplicate',
      label: duplicate,
      icon: IconDuplicate,
      run: () => emit('duplicate')
    },
    {
      id: 'pages-context-delete',
      label: deleteLabel,
      icon: IconDelete,
      disabled: !removable,
      run: () => emit('remove')
    }
  ]
})
</script>

<template>
  <PointerMenu :modal="false" :ui="{ content: 'min-w-36' }">
    <template #area>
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
    </template>
    <MenuRows :groups="[{ actions }]" />
  </PointerMenu>
</template>
