<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useEditorCommands, useI18n, type EditorCommandId } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { appPreferences } from '@/app/settings/preferences/store'
import { createEditorMenuActions } from '@/app/shell/menu/actions'
import { appMenuChecked } from '@/app/shell/menu/checked'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { getAppTheme } from '@/app/shell/theme'
import ZoomLevelField from '@/components/editor/ZoomLevelField.vue'
import AppShortcutText from '@/components/ui/menu/AppShortcutText.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

/** The zoom at the end of the top bar: its menu sets it and says what the canvas shows. */
interface Row {
  /** The app menu's item of the same name, whose key the row shows. */
  id: string
  label: string
  checked?: boolean
  disabled?: boolean
  run: () => void
}

const store = useEditorStore()
const { commands } = useEditorCommands()
const { menu: menuText, commands: commandText, panels } = useI18n()
const percent = computed(() => Math.round(store.state.zoom * 100))

/** Zooms about the middle of the canvas on show, which the side panels leave off centre. */
function zoomBy(delta: number) {
  const { x, y } = store.viewportScreenCenter()
  store.applyZoom(delta, x, y)
}

function command(id: EditorCommandId, label: string): Row {
  const { enabled, run } = commands[id]
  return { id, label, disabled: !enabled.value, run }
}

function preset(id: string, label: string, level: number): Row {
  const checked = Math.abs(store.state.zoom - level) < 0.005
  return { id, label, checked, run: () => store.zoomToLevel(level) }
}

const zooms = computed((): Row[] => [
  { id: 'zoom-in', label: menuText.value.zoomIn, run: () => zoomBy(-100) },
  { id: 'zoom-out', label: menuText.value.zoomOut, run: () => zoomBy(100) },
  { ...command('view.zoomFit', commandText.value.zoomToFit), disabled: false },
  command('view.zoomSelection', commandText.value.zoomToSelection),
  preset('zoom-50', commandText.value.zoomTo50, 0.5),
  preset('view.zoom100', commandText.value.zoomTo100, 1),
  preset('zoom-200', commandText.value.zoomTo200, 2)
])

const actions = createEditorMenuActions(store)
function option(id: string, label: string): Row {
  const checked = appMenuChecked(id, {
    state: store.state,
    theme: getAppTheme(),
    designIssuesOnCanvas: appPreferences.value.designCheck.showOnCanvas
  })
  return { id, label, checked, run: () => actions[id]?.() }
}

const options = computed((): Row[] => [
  option('view-pixel-grid', menuText.value.pixelGrid),
  option('snap-pixel-grid', menuText.value.snapToPixelGrid),
  option('view-rulers', panels.value.rulers),
  option('view-multiplayer-cursors', panels.value.multiplayerCursors),
  option('view-design-issues', menuText.value.designIssues)
])

/** Several options can be turned at once, so the menu stays open for them. */
function turn(row: Row, event: Event) {
  event.preventDefault()
  row.run()
}

const styles = useMenuUI({ content: 'min-w-52' })
const rowClass = menuItem({ justify: 'start', class: 'relative pl-7' })
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <button
        data-test-id="zoom-dropdown-trigger"
        class="ml-auto shrink-0 cursor-pointer rounded-md px-1 py-0.5 font-mono text-[11px] text-muted tabular-nums transition-colors hover:bg-(--pill-hover-bg) hover:text-surface"
      >
        {{ percent }}%
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="styles.content">
        <ZoomLevelField :percent="percent" @zoom="store.zoomToLevel" />
        <template v-for="rows in [zooms, options]" :key="rows[0].id">
          <DropdownMenuSeparator :class="styles.separator" />
          <DropdownMenuItem
            v-for="row in rows"
            :key="row.id"
            :disabled="row.disabled"
            :class="rowClass"
            @select="rows === options ? turn(row, $event) : row.run()"
          >
            <icon-hugeicons-check v-if="row.checked" class="absolute left-2 size-3.5" />
            <span class="flex-1">{{ row.label }}</span>
            <AppShortcutText v-if="appMenuShortcutLabel(row.id)">
              {{ appMenuShortcutLabel(row.id) }}
            </AppShortcutText>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
