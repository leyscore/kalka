<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useShortcutsMessages } from '@kalka/vue'

import { openShortcutsHelp } from '@/app/shell/keyboard/help'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { openExternalLink } from '@/app/shell/ui'
import MenuRows from '@/components/menu-rows/MenuRows.vue'
import type { MenuAction } from '@/components/menu-rows/rows'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { docsURL } from '@/constants'
import { panelRail } from '@/theme/panel/rail'

/** Help, as in Figma: the keyboard shortcuts in the app, the documentation in a new tab. */
const { menu, locale } = useI18n()
const messages = useShortcutsMessages()
const rail = panelRail()

const actions = computed((): MenuAction[] => [
  {
    id: 'panel-rail-shortcuts',
    label: menu.value.keyboardShortcuts,
    shortcut: appMenuShortcutLabel('keyboard-shortcuts'),
    run: openShortcutsHelp
  },
  {
    id: 'panel-rail-documentation',
    label: menu.value.documentation,
    external: true,
    run: () => openExternalLink(docsURL(locale.value))
  }
])
</script>

<template>
  <Tip side="right" :label="messages.help">
    <ButtonMenu side="right" :offset="8" :ui="{ content: 'min-w-52' }">
      <template #trigger>
        <button
          type="button"
          data-test-id="panel-rail-help"
          :aria-label="messages.help"
          :class="rail.item()"
        >
          <icon-hugeicons-help-circle :class="rail.icon()" />
        </button>
      </template>
      <MenuRows :groups="[{ actions }]" />
    </ButtonMenu>
  </Tip>
</template>
