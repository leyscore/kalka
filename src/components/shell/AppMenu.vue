<script setup lang="ts">
import { computed } from 'vue'

import { shortcutPlatform, useEditorCommands } from '@kalka/vue'

import { useCollabInjected } from '@/app/collab/context'
import { serverAccount } from '@/app/collab/server/account'
import { isServerRoom } from '@/app/collab/server/documents'
import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useAppMenu } from '@/app/shell/menu/app-menu'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { resolvedAppTheme } from '@/app/shell/theme'
import BrandMark from '@/components/brand/BrandMark.vue'
import ServerFileChip from '@/components/collab-panel/ServerFileChip.vue'
import AppMenuButton from '@/components/shell/AppMenuButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { IS_TAURI } from '@/constants'

/**
 * The start of the editor's top bar: the menu, the tabs it is given, then undo and redo. In the
 * desktop app the bar moves the window, so each control here opts out of the drag (`no-drag`).
 */

/** The macOS desktop app keeps its menu in the system menu bar; elsewhere the logo opens it. */
const inSystemBar = IS_TAURI && shortcutPlatform() === 'mac'
const { topMenus } = useAppMenu()

const collab = useCollabInjected()
/** The server that keeps the active document, when it is a server document. */
const documentServer = computed(() => {
  const room = collab?.room.value.roomId
  if (!room || !isServerRoom(room)) return null
  return serverAccount.value?.serverName ?? null
})
/** Read-only by the account's role, or because the file is shared to view. */
const viewOnly = useDocumentViewOnly()

// Undo and redo sit by the document's name, where people look for them first.
const { commands } = useEditorCommands()
const undo = commands['edit.undo']
const redo = commands['edit.redo']

/** A command's name with the key its menu item shows, for the button's tip. */
function tip({ id, label }: typeof undo): string {
  const shortcut = appMenuShortcutLabel(id)
  return shortcut ? `${label} (${shortcut})` : label
}
</script>

<template>
  <div class="flex min-w-0 items-center gap-1">
    <BrandMark
      v-if="inSystemBar"
      data-test-id="app-logo"
      variant="app-icon"
      :appearance="resolvedAppTheme"
      class="me-1 size-6 rounded-md"
    />
    <AppMenuButton v-else :menus="topMenus">
      <BrandMark
        data-test-id="app-logo"
        variant="app-icon"
        :appearance="resolvedAppTheme"
        class="size-6 rounded-md"
      />
    </AppMenuButton>
    <!-- The tabs: the active one is the document's name. -->
    <slot />
    <ServerFileChip
      v-if="documentServer"
      class="no-drag"
      :server-name="documentServer"
      :view-only="viewOnly"
    />
    <IconButton
      :label="tip(undo)"
      data-test-id="app-undo"
      class="no-drag size-7 rounded-md"
      :disabled="!undo.enabled.value"
      @click="undo.run()"
    >
      <icon-hugeicons-undo-02 class="size-[15px]" />
    </IconButton>
    <IconButton
      :label="tip(redo)"
      data-test-id="app-redo"
      class="no-drag size-7 rounded-md"
      :disabled="!redo.enabled.value"
      @click="redo.run()"
    >
      <icon-hugeicons-redo-02 class="size-[15px]" />
    </IconButton>
  </div>
</template>
