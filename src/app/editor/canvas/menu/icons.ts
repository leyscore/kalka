import type { Component } from 'vue'
import IconPaste from '~icons/hugeicons/clipboard'
import IconComponent from '~icons/hugeicons/component'
import IconCopy from '~icons/hugeicons/copy'
import IconDuplicate from '~icons/hugeicons/copy-plus'
import IconDelete from '~icons/hugeicons/delete-02'
import IconVisibility from '~icons/hugeicons/eye'
import IconGroup from '~icons/hugeicons/group'
import IconAutoLayout from '~icons/hugeicons/layout-panel-top'
import IconLock from '~icons/hugeicons/lock'
import IconComment from '~icons/hugeicons/message-circle'
import IconCut from '~icons/hugeicons/scissors'
import IconAsk from '~icons/hugeicons/sparkles'
import IconUngroup from '~icons/hugeicons/ungroup'

import type { EditorCommandId } from '@kalka/vue'

/** The canvas menu's icons: on what is used every day, so the eye finds it without reading. */
export { IconAsk, IconComment }

export const CLIPBOARD_ICONS = {
  copy: IconCopy,
  cut: IconCut,
  paste: IconPaste
}

export const COMMAND_ICONS: Partial<Record<EditorCommandId, Component>> = {
  'selection.duplicate': IconDuplicate,
  'selection.delete': IconDelete,
  'selection.createComponent': IconComponent,
  'selection.createInstance': IconComponent,
  'selection.wrapInAutoLayout': IconAutoLayout,
  'selection.group': IconGroup,
  'selection.ungroup': IconUngroup,
  'selection.toggleVisibility': IconVisibility,
  'selection.toggleLock': IconLock
}
