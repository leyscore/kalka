<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger
} from 'reka-ui'

import { useI18n } from '@kalka/vue'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import { useAfterClose } from '@/components/variables/menu/useAfterClose'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** The context menu of the list, around it: what can be done to the selected tokens. */
const { variables: messages, pages } = useI18n()
const { selected, filter, list, duplicate, moveToGroup, nameGroup, remove } = useTokensPanel()

const row = 'justify-start gap-2'
const classes = useMenuUI({ content: 'w-52', item: row })
const danger = menuItem({ class: `${row} text-error` })

/** Both open a field, which the menu would take the keyboard from as it closes. */
const { after, closed } = useAfterClose()
const rename = () => after(() => selected.value[0] && list.value?.rename(selected.value[0]))
const startGroup = () => after(() => nameGroup(selected.value))
</script>

<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child><slot /></ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent
        :class="classes.content"
        data-test-id="variables-row-menu"
        @close-auto-focus="closed"
      >
        <ContextMenuItem v-if="selected.length === 1" :class="classes.item" @select="rename">
          <icon-hugeicons-pencil :class="classes.icon" />
          {{ pages.rename }}
        </ContextMenuItem>
        <ContextMenuItem
          :class="classes.item"
          data-test-id="variables-duplicate"
          @select="duplicate(selected)"
        >
          <icon-hugeicons-copy :class="classes.icon" />
          {{ messages.duplicate }}
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger :class="classes.subTrigger" data-test-id="variables-move-to-group">
            <icon-hugeicons-folder-input :class="classes.icon" />
            <span class="flex-1">{{ messages.moveToGroup }}</span>
            <icon-hugeicons-chevron-right :class="classes.icon" />
          </ContextMenuSubTrigger>
          <ContextMenuPortal>
            <ContextMenuSubContent :class="classes.content">
              <ContextMenuItem :class="classes.item" @select="moveToGroup(selected, '')">
                {{ messages.noGroup }}
              </ContextMenuItem>
              <ContextMenuItem
                v-for="{ path } in filter.tree.value"
                :key="path"
                :class="classes.item"
                @select="moveToGroup(selected, path)"
              >
                {{ path }}
              </ContextMenuItem>
              <ContextMenuSeparator :class="classes.separator" />
              <ContextMenuItem
                :class="classes.item"
                data-test-id="variables-new-group"
                @select="startGroup"
              >
                <icon-hugeicons-folder-plus :class="classes.icon" />
                {{ messages.newGroup }}
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuPortal>
        </ContextMenuSub>
        <ContextMenuSeparator :class="classes.separator" />
        <ContextMenuItem
          :class="danger"
          data-test-id="variables-delete-selected"
          @select="remove(selected)"
        >
          <icon-hugeicons-delete-02 :class="classes.icon" />
          {{ messages.deleteVariables }}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
