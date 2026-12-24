<script setup lang="ts">
import { refDebounced, useElementSize } from '@vueuse/core'
import { clamp, isEqual } from 'es-toolkit'
import { computed, useTemplateRef } from 'vue'

import { breakpointsOf } from '@kalka/scene-graph'
import {
  useCommentsMessages,
  useI18n,
  usePrototypeMessages,
  useReviewMessages,
  useStateMessages,
  useVersionsMessages
} from '@kalka/vue'

import { askForVersions, promptAtSelection, selectionPrompt } from '@/app/ai/chat/prompt-bar'
import { framesBounds } from '@/app/ai/versions/frames'
import { queueVersionJob } from '@/app/ai/versions/requests'
import { versionSetsOf } from '@/app/ai/versions/set'
import { SCREEN_STATES, type ScreenState } from '@/app/ai/versions/themes'
import { mayComment, startCommentOn } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { addBreakpoint, BREAKPOINT_PRESETS } from '@/app/editor/breakpoints/actions'
import { usePagePlay } from '@/app/editor/page-states/preview'
import { openDataFillDialog } from '@/app/editor/sample-data/data'
import { fillSelectionWithExamples } from '@/app/editor/sample-data/fill'
import { requestReview } from '@/app/review/use'
import { appRuntimeConfig } from '@/app/runtime/config'
import { aiHidden } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { selectionBarTheme } from '@/theme/chat/prompt-bar'

import type { SelectionChoice } from './handle'
import SelectionBarMenu from './SelectionBarMenu.vue'

/**
 * Under the screen selected, what is done most with it: ask for a change, see it three ways, in
 * its other states or on a phone, fill it with examples, have it reviewed, comment on it. It comes once the screen rests, so it never trails a drag,
 * and leaves its place to the field and to the choice between versions.
 */
const { view } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
}>()

const store = useEditorStore()
const { ai, panels } = useI18n()
const versions = useVersionsMessages()
const comments = useCommentsMessages()
const samples = usePrototypeMessages()
const reviews = useReviewMessages()
const pageStates = useStateMessages()
const { canPlay, isPlaying, toggle: togglePlay } = usePagePlay(store)
const ui = selectionBarTheme()
const prompt = selectionPrompt()
const layer = useTemplateRef<HTMLElement>('layer')
const { width, height } = useElementSize(layer)
const bar = useTemplateRef<HTMLElement>('bar')
const { width: barWidth, height: barHeight } = useElementSize(bar, undefined, { box: 'border-box' })

const VERSIONS = 3
/**
 * Clear of the size shown under the selection, and of the tools at the bottom. A screen fitted to
 * the canvas leaves less room than that: the bar then moves up, over the end of it at most.
 */
const ROOM = { gap: 36, bar: 78, foot: 76, side: 12, over: 64 }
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
  return choosing || prompt.value?.store === store ? null : node
})

/** Read again on every change, since a rename keeps the same layer. */
const screenName = computed(() => {
  void store.state.sceneVersion
  return screen.value?.name ?? ''
})

interface Place {
  id: string
  left: number
  top: number
}
const place = computed<Place | null>((previous) => {
  void store.state.sceneVersion
  if (!appRuntimeConfig.showChrome || store.state.viewOnly || !screen.value) return null
  const box = framesBounds(store.graph, [screen.value.id])
  if (!box) return null
  const { panX, panY, zoom } = view
  const bottom = box.bottom * zoom + panY
  const lowest = height.value - ROOM.foot - ROOM.bar
  // Nothing to hold on to once the bottom of the screen is out of view.
  if (bottom < 0 || bottom > lowest + ROOM.over) return null
  const next = {
    id: screen.value.id,
    left: ((box.x + box.right) / 2) * zoom + panX,
    top: Math.min(bottom + ROOM.gap, lowest)
  }
  return isEqual(previous, next) ? (previous ?? next) : next
})
const rested = refDebounced(place, REST_MS)
const shown = computed(() => (isEqual(rested.value, place.value) ? place.value : null))
/** The middle of the bar, moved so that no end of it leaves the canvas. */
const middle = computed(() => {
  const half = barWidth.value / 2 + ROOM.side
  return clamp(shown.value?.left ?? 0, half, Math.max(half, width.value - half))
})
/** On a narrow canvas the bar takes more rows, and moves up so they stay clear of the tools. */
const topEdge = computed(() =>
  Math.min(shown.value?.top ?? 0, height.value - ROOM.foot - barHeight.value)
)

function writeStates(states?: readonly ScreenState[]): void {
  if (screen.value) queueVersionJob({ kind: 'states', store, screenId: screen.value.id, states })
}
const states = computed<SelectionChoice[]>(() => {
  const t = versions.value
  const words = {
    empty: [t.stateEmpty, t.stateEmptyHint],
    loading: [t.stateLoading, t.stateLoadingHint],
    error: [t.stateError, t.stateErrorHint],
    'long-text': [t.stateLongText, t.stateLongTextHint]
  }
  return [
    ...SCREEN_STATES.map((state) => {
      const [label, hint] = words[state]
      return { label, hint, run: () => writeStates([state]) }
    }),
    { label: t.statesAll, apart: true, run: () => writeStates() }
  ]
})

const examples = computed<SelectionChoice[]>(() => {
  const t = samples.value
  return [
    { label: t.fillRealistic, run: () => fillSelectionWithExamples(store, 'realistic') },
    { label: t.fillHard, run: () => fillSelectionWithExamples(store, 'hard') },
    { label: t.fillEmpty, run: () => fillSelectionWithExamples(store, 'empty') },
    { label: t.fillWithData, apart: true, run: () => openDataFillDialog(store) }
  ]
})

const PHONE = BREAKPOINT_PRESETS.find(({ key }) => key === 'phone')
/** A phone version is offered once, on a screen wider than a phone that is not one itself. */
const phoneMissing = computed(() => {
  void store.state.sceneVersion
  const node = screen.value
  if (!node || !PHONE || node.responsiveSource || node.width <= PHONE.width) return false
  return !breakpointsOf(store.graph, node.id).some((version) => version.width === PHONE.width)
})
function addPhone(): void {
  if (screen.value && PHONE)
    void addBreakpoint(store, screen.value.id, PHONE.width, panels.value.breakpointPhone)
}
</script>

<template>
  <div ref="layer" :class="ui.layer()">
    <div
      v-if="shown && screen"
      ref="bar"
      role="toolbar"
      :aria-label="ai.selectionActions"
      :class="ui.bar()"
      :style="{ left: `${middle}px`, top: `${topEdge}px` }"
      data-test-id="selection-bar"
      @pointerdown.stop
    >
      <div v-if="!aiHidden" :class="ui.request()">
        <button type="button" :class="ui.ask()" @click="promptAtSelection()">
          <span :class="ui.askText()">{{ ai.selectionAsk({ name: screenName }) }}</span>
        </button>
        <IconButton :label="ai.dictate" @click="promptAtSelection({ dictate: true })">
          <icon-hugeicons-mic-01 class="size-3.5" />
        </IconButton>
        <!-- Part of the field for the pointer; the keyboard and screen readers have the field. -->
        <span aria-hidden="true" :class="ui.askIcon()" @click="promptAtSelection()">
          <icon-hugeicons-arrow-up-02 class="size-3.5" />
        </span>
      </div>
      <div :class="ui.actions()" :data-under="!aiHidden">
        <template v-if="!aiHidden">
          <button type="button" :class="ui.action()" @click="askForVersions(VERSIONS)">
            <icon-hugeicons-layers-01 aria-hidden="true" :class="ui.icon()" />
            {{ versions.count({ count: VERSIONS }) }}
          </button>
          <SelectionBarMenu
            :label="versions.states"
            :heading="versions.statesBeside"
            :choices="states"
          >
            <template #icon>
              <icon-hugeicons-grid-view aria-hidden="true" :class="ui.icon()" />
            </template>
          </SelectionBarMenu>
        </template>
        <button
          v-if="canPlay"
          type="button"
          :class="ui.action()"
          :aria-label="isPlaying ? pageStates.stop : pageStates.play"
          data-test-id="selection-play"
          @click="togglePlay"
        >
          <icon-hugeicons-stop v-if="isPlaying" aria-hidden="true" :class="ui.icon()" />
          <icon-hugeicons-play v-else aria-hidden="true" :class="ui.icon()" />
          {{ isPlaying ? pageStates.stopBrief : pageStates.playBrief }}
        </button>
        <button v-if="phoneMissing" type="button" :class="ui.action()" @click="addPhone">
          <icon-hugeicons-smart-phone-01 aria-hidden="true" :class="ui.icon()" />
          {{ panels.breakpointPhone }}
        </button>
        <SelectionBarMenu
          :label="samples.examples"
          :heading="samples.fillWithExamples"
          :choices="examples"
        >
          <template #icon>
            <icon-hugeicons-database-01 aria-hidden="true" :class="ui.icon()" />
          </template>
        </SelectionBarMenu>
        <button
          v-if="!aiHidden"
          type="button"
          :class="ui.action()"
          @click="requestReview(store, reviews, [shown.id])"
        >
          <icon-hugeicons-checkmark-badge-01 aria-hidden="true" :class="ui.icon()" />
          {{ reviews.review }}
        </button>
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
  </div>
</template>
