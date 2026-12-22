<script setup lang="ts">
import { refDebounced, useElementSize } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, useTemplateRef } from 'vue'

import { useCommentsMessages, useI18n, useVersionsMessages } from '@kalka/vue'

import { askForVersions, promptAtSelection, selectionPrompt } from '@/app/ai/chat/prompt-bar'
import { framesBounds } from '@/app/ai/versions/frames'
import { versionSetsOf } from '@/app/ai/versions/set'
import { mayComment, startCommentOn } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { aiHidden } from '@/app/settings/preferences/store'
import { islandsOn } from '@/app/shell/workspace/layout'
import { selectionBarTheme } from '@/theme/chat/prompt-bar'

/**
 * Under a screen selected on the full-screen canvas, what is done most with it: ask the agent,
 * see it three ways, comment on it. It comes once the screen rests, so it never trails a drag,
 * and leaves its place to the field and to the choice between versions.
 */
const { view } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
}>()

const store = useEditorStore()
const { tools } = useI18n()
const versions = useVersionsMessages()
const comments = useCommentsMessages()
const ui = selectionBarTheme()
const prompt = selectionPrompt()
const layer = useTemplateRef<HTMLElement>('layer')
const { height } = useElementSize(layer)

const VERSIONS = 3
/** Clear of the size shown under the selection, and of the tools at the bottom. */
const ROOM = { gap: 36, bar: 36, foot: 64 }
const REST_MS = 180

/** The one screen selected, when nothing else speaks for it. */
const screen = computed(() => {
  void store.state.sceneVersion
  const [id, ...others] = store.state.selectedIds
  const node = id === undefined || others.length > 0 ? undefined : store.graph.getNode(id)
  if (node?.type !== 'FRAME' || node.parentId !== view.currentPageId) return null
  const choosing = versionSetsOf(store).value.some(
    ({ frames, status }) => status !== 'decided' && frames.some((frame) => frame.id === node.id)
  )
  return choosing || prompt.value?.store === store ? null : node.id
})

interface Place {
  id: string
  left: number
  top: number
}
const place = computed<Place | null>((previous) => {
  void store.state.sceneVersion
  if (!islandsOn.value || store.state.viewOnly || !screen.value) return null
  const box = framesBounds(store.graph, [screen.value])
  if (!box) return null
  const { panX, panY, zoom } = view
  const next = {
    id: screen.value,
    left: ((box.x + box.right) / 2) * zoom + panX,
    top: box.bottom * zoom + panY + ROOM.gap
  }
  // Nothing to hold on to once the bottom of the screen is out of view.
  if (next.top > height.value - ROOM.foot - ROOM.bar) return null
  return isEqual(previous, next) ? (previous ?? next) : next
})
const rested = refDebounced(place, REST_MS)
const shown = computed(() => (isEqual(rested.value, place.value) ? place.value : null))
</script>

<template>
  <div ref="layer" :class="ui.layer()">
    <div
      v-if="shown"
      role="toolbar"
      :aria-label="tools.askAI"
      :class="ui.bar()"
      :style="{ left: `${shown.left}px`, top: `${shown.top}px` }"
      data-test-id="selection-bar"
      @pointerdown.stop
    >
      <template v-if="!aiHidden">
        <button type="button" :class="ui.action()" @click="promptAtSelection()">
          <icon-hugeicons-sparkles aria-hidden="true" :class="ui.icon()" />
          {{ tools.askAI }}
        </button>
        <button type="button" :class="ui.action()" @click="askForVersions(VERSIONS)">
          <icon-hugeicons-layers-01 aria-hidden="true" :class="ui.icon()" />
          {{ versions.count({ count: VERSIONS }) }}
        </button>
      </template>
      <button
        v-if="mayComment(store)"
        type="button"
        :class="ui.action()"
        @click="startCommentOn(store, shown.id)"
      >
        <icon-hugeicons-comment-01 aria-hidden="true" :class="ui.icon()" />
        {{ comments.tool }}
      </button>
    </div>
  </div>
</template>
