<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'

import { useI18n, useShortcutsMessages } from '@kalka/vue'

import { openShortcutsHelp } from '@/app/shell/keyboard/help'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { openExternalLink } from '@/app/shell/ui'
import { useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'
import { docsURL } from '@/constants'
import { panelRail } from '@/theme/panel/rail'

/** Help, as in Figma: the keyboard shortcuts in the app, the documentation in a new tab. */
const { menu, locale } = useI18n()
const messages = useShortcutsMessages()
const rail = panelRail()
const styles = useMenuUI({ content: 'min-w-52' })
</script>

<template>
  <DropdownMenuRoot>
    <Tip side="right" :label="messages.help">
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          data-test-id="panel-rail-help"
          :aria-label="messages.help"
          :class="rail.item()"
        >
          <icon-hugeicons-help-circle :class="rail.icon()" />
        </button>
      </DropdownMenuTrigger>
    </Tip>
    <DropdownMenuPortal>
      <DropdownMenuContent side="right" align="end" :side-offset="8" :class="styles.content">
        <DropdownMenuItem :class="styles.item" @select="openShortcutsHelp">
          <span>{{ menu.keyboardShortcuts }}</span>
          <span :class="styles.shortcut">{{ appMenuShortcutLabel('keyboard-shortcuts') }}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          data-test-id="panel-rail-documentation"
          :class="styles.item"
          @select="openExternalLink(docsURL(locale))"
        >
          <span>{{ menu.documentation }}</span>
          <icon-hugeicons-square-arrow-out-up-right :class="styles.icon" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
