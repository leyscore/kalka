<script setup lang="ts">
import { computed } from 'vue'
import IconDuplicate from '~icons/hugeicons/copy'
import IconDelete from '~icons/hugeicons/delete-02'
import IconMove from '~icons/hugeicons/folder-input'
import IconNewGroup from '~icons/hugeicons/folder-plus'
import IconRename from '~icons/hugeicons/pencil'

import { useI18n } from '@kalka/vue'

import MenuRows from '@/components/menu-rows/MenuRows.vue'
import type { MenuAction, MenuActionGroup } from '@/components/menu-rows/rows'
import PointerMenu from '@/components/ui/menu/PointerMenu.vue'
import { useAfterClose } from '@/components/ui/menu/useAfterClose'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** The context menu of the list, around it: what can be done to the selected tokens. */
const { variables: messages, pages } = useI18n()
const { selected, filter, list, duplicate, moveToGroup, nameGroup, remove } = useTokensPanel()

/** Both open a field, which the menu would take the keyboard from as it closes. */
const { after, closed } = useAfterClose()
const rename = () => after(() => selected.value[0] && list.value?.rename(selected.value[0]))
const startGroup = () => after(() => nameGroup(selected.value))

/** The groups the tokens can go to: none, one there is, or a new one. */
const destinations = computed((): MenuActionGroup[] => {
  const into = (path: string, label = path): MenuAction => ({
    id: `variables-group-${path}`,
    label,
    run: () => moveToGroup(selected.value, path)
  })
  const start: MenuAction = {
    id: 'variables-new-group',
    label: messages.value.newGroup,
    icon: IconNewGroup,
    run: startGroup
  }
  const existing = filter.tree.value.map(({ path }) => into(path))
  return [{ actions: [into('', messages.value.noGroup), ...existing] }, { actions: [start] }]
})

const groups = computed((): MenuActionGroup[] => {
  const t = messages.value
  const renaming = {
    id: 'variables-rename',
    label: pages.value.rename,
    icon: IconRename,
    run: rename
  }
  return [
    {
      actions: [
        ...(selected.value.length === 1 ? [renaming] : []),
        {
          id: 'variables-duplicate',
          label: t.duplicate,
          icon: IconDuplicate,
          run: () => duplicate(selected.value)
        },
        {
          id: 'variables-move-to-group',
          label: t.moveToGroup,
          icon: IconMove,
          sub: destinations.value
        }
      ]
    },
    {
      actions: [
        {
          id: 'variables-delete-selected',
          label: t.deleteVariables,
          icon: IconDelete,
          danger: true,
          run: () => remove(selected.value)
        }
      ]
    }
  ]
})
</script>

<template>
  <PointerMenu
    :ui="{ content: 'w-52' }"
    data-test-id="variables-row-menu"
    @close-auto-focus="closed"
  >
    <template #area><slot /></template>
    <template #default="{ classes }">
      <MenuRows :groups="groups" :panel="classes.content" />
    </template>
  </PointerMenu>
</template>
