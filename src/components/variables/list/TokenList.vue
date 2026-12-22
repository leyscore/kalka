<script setup lang="ts">
import { unrefElement } from '@vueuse/core'
import { ListboxContent, ListboxGroup, ListboxGroupLabel, ListboxRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  type ComponentPublicInstance
} from 'vue'

import type { VariableCollection } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import { clickSelection } from '@/app/editor/tokens/selection'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import TokenListRow from '@/components/variables/list/TokenListRow.vue'
import TokenModeColumn from '@/components/variables/list/TokenModeColumn.vue'
import { NAME_CELL, useCellEditing } from '@/components/variables/list/useCellEditing'
import { useRowDrag } from '@/components/variables/list/useRowDrag'
import TokenRowMenu from '@/components/variables/menu/TokenRowMenu.vue'
import { useTokensPanel, type TokenListHandle } from '@/components/variables/useTokensPanel'
import theme from '@/theme/tokens/list'

/**
 * The tokens of a collection that pass the panel's filters, under the names of their groups. It
 * is a list box that also takes Cmd, Ctrl and Shift clicks, drags, and typing in its cells.
 */
const { collection, only } = defineProps<{
  collection: VariableCollection
  /** The one mode to show, where there is no room for them all. */
  only?: string
}>()
defineSlots<{ footer?: () => unknown }>()

const { variables: messages } = useI18n()

const panel = useTokensPanel()
const { editor, selected, codeShown } = panel
const list = tv(theme)
const classes = computed(() => slotClasses(list({ code: codeShown.value })))
const groups = panel.filter.shown
const order = computed(() => groups.value.flatMap(({ rows }) => rows.map((row) => row.variable.id)))

const modes = computed(() =>
  only === undefined ? collection.modes : collection.modes.filter(({ modeId }) => modeId === only)
)
const columns = computed(() => ({ '--token-modes': modes.value.length }))

/** The mode whose settings are open; a mode just added opens on its own, to be named. */
const openMode = ref<string | null>(null)
function addMode() {
  const before = new Set(collection.modes.map(({ modeId }) => modeId))
  panel.addMode()
  const added = editor.getCollection(collection.id)?.modes.find(({ modeId }) => !before.has(modeId))
  if (added) void nextTick(() => (openMode.value = added.modeId))
}

const editing = useCellEditing()
const drag = useRowDrag(() => order.value, panel.reorder)

const content = useTemplateRef<ComponentPublicInstance>('content')
const handle: TokenListHandle = {
  focus() {
    // The list box renders a form field beside its element, so that is found from inside it.
    const inside = unrefElement(content)
    inside?.closest<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true })
  },
  rename: (id) => editing.edit(id, NAME_CELL)
}
onMounted(() => {
  panel.list.value = handle
})
onBeforeUnmount(() => {
  if (panel.list.value === handle) panel.list.value = null
})

/** The last row clicked without Shift, where a range starts. */
const anchor = ref<string | null>(null)

function select(event: CustomEvent<{ originalEvent: Event }>, id: string) {
  const click = event.detail.originalEvent
  if (!(click instanceof MouseEvent)) return
  const toggle = click.metaKey || click.ctrlKey
  const extend = click.shiftKey && !toggle
  const next = clickSelection({ id, toggle, extend }, selected.value, order.value, anchor.value)
  if (next === null || toggle) anchor.value = id
  if (next === null) return
  event.preventDefault()
  selected.value = next
}

/** The menu acts on the selection, so the row it opens on joins it unless it is part of it. */
function selectForMenu({ target }: MouseEvent) {
  const row = target instanceof Element && target.closest<HTMLElement>('[data-variable-id]')
  const id = row ? row.dataset.variableId : undefined
  if (id && !selected.value.includes(id)) selected.value = [id]
}

function removeSelected(event: KeyboardEvent) {
  if (editing.active() || selected.value.length === 0) return
  event.preventDefault()
  panel.remove(selected.value)
}
</script>

<template>
  <ListboxRoot
    v-model="selected"
    multiple
    selection-behavior="replace"
    highlight-on-hover
    :class="classes.root"
    data-test-id="token-list"
    @keydown.delete="removeSelected"
  >
    <div :class="classes.content">
      <!-- Keys pressed on the columns are theirs: Delete there must not reach the selected rows. -->
      <div v-if="only === undefined" :class="classes.header" :style="columns" @keydown.stop>
        <span>{{ messages.name }}</span>
        <span v-if="codeShown">{{ messages.cssName }}</span>
        <TokenModeColumn
          v-for="mode in modes"
          :key="mode.modeId"
          :collection="collection"
          :mode="mode"
          :code="codeShown"
          :open="openMode === mode.modeId"
          @update:open="openMode = $event ? mode.modeId : null"
        />
        <IconButton :label="messages.addMode" data-test-id="variables-add-mode" @click="addMode">
          <icon-hugeicons-plus class="size-3.5" />
        </IconButton>
      </div>
      <TokenRowMenu>
        <ListboxContent
          ref="content"
          :class="classes.groups"
          :aria-label="collection.name"
          @contextmenu.capture="selectForMenu"
        >
          <ListboxGroup v-for="{ path, rows } in groups" :key="path">
            <ListboxGroupLabel v-if="path" :class="classes.group">{{ path }}</ListboxGroupLabel>
            <div :class="classes.card">
              <TokenListRow
                v-for="row in rows"
                :key="row.variable.id"
                :ref="(element) => drag.bind(row.variable.id, element)"
                v-bind="drag.state(row.variable.id)"
                :row="row"
                :modes="modes"
                :code="codeShown"
                :name-label="messages.name"
                :editing="editing.inRow(row.variable.id)"
                :style="columns"
                @select="select($event, row.variable.id)"
                @edit="editing.edit(row.variable.id, $event)"
                @rename="editor.renameVariable(row.variable.id, $event)"
                @set-value="
                  (modeId, value) => editor.updateVariableValue(row.variable.id, modeId, value)
                "
              />
            </div>
          </ListboxGroup>
          <p v-if="groups.length === 0" :class="classes.empty">{{ messages.noVariables }}</p>
        </ListboxContent>
      </TokenRowMenu>
      <div v-if="$slots.footer" :class="classes.footer" @keydown.stop><slot name="footer" /></div>
    </div>
  </ListboxRoot>
</template>
