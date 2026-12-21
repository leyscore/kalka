<script setup lang="ts">
import {
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuTrigger,
  TreeItem,
  TreeVirtualizer
} from 'reka-ui'
import { reactive, useTemplateRef, watch } from 'vue'

import {
  LayerTreeItem,
  LayerTreeRoot,
  useInlineRename,
  type LayerNode,
  type LayerSelectionMode
} from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import CanvasMenu from '@/components/canvas/CanvasMenu.vue'
import { useFlip } from '@/components/ui/motion/useFlip'
import { useGlide } from '@/components/ui/motion/useGlide'
import { LAYER_INDENT, LAYER_ROW_HEIGHT, layerTree } from '@/theme/layers/tree'
import { glidePills } from '@/theme/motion/glide'

import { useLayerIssues } from './issues'
import LayerItem from './LayerItem.vue'
import LayerRenameRow from './LayerRenameRow.vue'

/** The current page's layers, front to back: select, fold, drag, rename, lock and hide them. */
defineOptions({ inheritAttrs: false })

const store = useEditorStore()
const issues = useLayerIssues(store)
const rename = useInlineRename<string>((id, name) => store.renameNode(id, name))
const { frame, viewport: viewportClass } = layerTree()

// A command or a double click on the canvas asks for a rename through the editor's state.
watch(
  () => store.state.renameNodeId,
  (id) => {
    if (!id) return
    store.state.renameNodeId = null
    const layer = store.graph.getNode(id)
    if (layer) rename.start(id, layer.name)
  },
  { immediate: true }
)

/** The virtual list does not know what it lists: here, always the layers given to the tree. */
function asLayer(value: object): LayerNode {
  const isLayer = (item: object): item is LayerNode => 'id' in item && 'layoutMode' in item
  if (!isLayer(value)) throw new TypeError('The layer tree lists something else than a layer')
  return value
}

/** The list hands what scrolls it to its rows alone, so a row passes it on to the tree. */
function bindRow<Bind>(bind: Bind, takeVirtualizer: () => void): Bind {
  takeVirtualizer()
  return bind
}

/** The keys held during the click, or the key press, that selects a row. */
function selectionMode(event: MouseEvent | KeyboardEvent): LayerSelectionMode {
  const { ctrlKey, metaKey, shiftKey } = event
  return { additive: ctrlKey || metaKey, range: shiftKey }
}

/** A click selects; only the arrow and the keyboard open and close a layer. */
function keepFold(event: CustomEvent<{ originalEvent: Event }>) {
  if (event.detail.originalEvent.type === 'click') event.preventDefault()
}

/** The menu acts on the selection, so the row it is opened on joins it first. */
function selectForMenu({ target }: MouseEvent) {
  const row = target instanceof Element ? target.closest<HTMLElement>('[data-node-id]') : null
  const id = row?.dataset.nodeId
  if (id && !store.state.selectedIds.has(id)) store.select([id])
}

/** Whether the focus only moves from one part of the tree to another. */
function staysInTree({ currentTarget, relatedTarget }: FocusEvent): boolean {
  return (
    currentTarget instanceof Node &&
    relatedTarget instanceof Node &&
    currentTarget.contains(relatedTarget)
  )
}

const viewport = useTemplateRef<HTMLElement>('viewport')
// A hover highlight glides between rows; selected rows keep their own tint above it.
useGlide(viewport, { items: '[data-slot="row"]', hover: true, pillClass: glidePills.hover })
// Rows slide to their new place when layers are reordered, opened or closed.
useFlip(viewport, { items: '[data-node-id]', key: 'data-node-id' })
</script>

<template>
  <LayerTreeRoot v-slot="{ actions }" :indent-per-level="LAYER_INDENT">
    <ContextMenuRoot :modal="false">
      <div
        v-bind="$attrs"
        :class="frame()"
        @focusin="actions.setFocused(true)"
        @focusout="actions.setFocused(staysInTree($event))"
      >
        <ContextMenuTrigger as-child @contextmenu="selectForMenu">
          <div
            ref="viewport"
            data-test-id="layers-scroll"
            data-slot="viewport"
            :class="viewportClass()"
          >
            <TreeVirtualizer
              v-slot="{ item, virtualizer }"
              :estimate-size="LAYER_ROW_HEIGHT"
              :text-content="(value) => reactive(asLayer(value)).name"
            >
              <TreeItem
                v-slot="{ isExpanded }"
                v-bind="bindRow(item.bind, () => actions.setVirtualizer(virtualizer))"
                as-child
                @select.prevent="
                  actions.select(asLayer(item.value).id, selectionMode($event.detail.originalEvent))
                "
                @toggle="keepFold"
              >
                <LayerTreeItem
                  v-slot="{ node: layer }"
                  :node="asLayer(item.value)"
                  :level="item.level"
                  :has-children="item.hasChildren"
                >
                  <LayerRenameRow
                    v-if="rename.editingId.value === layer.id"
                    :layer
                    :level="item.level"
                    :foldable="item.hasChildren"
                    :expanded="isExpanded"
                    :edit="rename"
                    @fold="actions.toggleExpand(layer.id)"
                  />
                  <LayerItem
                    v-else
                    :layer
                    :level="item.level"
                    :foldable="item.hasChildren"
                    :expanded="isExpanded"
                    :issue="issues?.get(layer.id)"
                    @rename="rename.start(layer.id, layer.name)"
                  />
                </LayerTreeItem>
              </TreeItem>
            </TreeVirtualizer>
          </div>
        </ContextMenuTrigger>
      </div>
      <ContextMenuPortal>
        <CanvasMenu />
      </ContextMenuPortal>
    </ContextMenuRoot>
  </LayerTreeRoot>
</template>
