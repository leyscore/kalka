<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import type { ViewportTransform } from '@kalka/core/geometry'
import { useVersionsMessages } from '@kalka/vue'

import { framesBounds } from '@/app/ai/versions/frames'
import { keepAllVersions, keepVersion, type KeepLabels } from '@/app/ai/versions/keep'
import { queueVersionJob } from '@/app/ai/versions/requests'
import {
  liveFrames,
  updateVersionSet,
  versionSetsOf,
  type VersionFrame,
  type VersionSet
} from '@/app/ai/versions/set'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import Tip from '@/components/ui/overlay/Tip.vue'
import { versionBarTheme } from '@/theme/chat/versions'

/**
 * Under versions being written, what they are; once written, a choice in one click: keep one,
 * keep them all, or mix some into a new one.
 */
const { view, drawn } = defineProps<{
  view: { panX: number; panY: number; zoom: number; currentPageId: string }
  drawn?: ViewportTransform | null
}>()

const store = useEditorStore()
const t = useVersionsMessages()
const ui = versionBarTheme()
const placement = computed(() => drawn ?? view)

interface Bar {
  set: VersionSet
  frames: VersionFrame[]
  left: number
  top: number
}

const bars = computed<Bar[]>(() => {
  void store.state.sceneVersion
  const { panX, panY, zoom } = placement.value
  return versionSetsOf(store).value.flatMap((set) => {
    if (set.status === 'decided' || set.pageId !== view.currentPageId) return []
    const frames = liveFrames(store, set)
    const box = framesBounds(
      store.graph,
      frames.map((frame) => frame.id)
    )
    if (!box) return []
    return [
      {
        set,
        frames,
        left: ((box.x + box.right) / 2) * zoom + panX,
        top: box.bottom * zoom + panY
      }
    ]
  })
})

function labels(): KeepLabels {
  return {
    discardedPage: t.value.discardedPage,
    decisionTitle: (request) => t.value.decisionTitle({ request }),
    original: (name) => t.value.decisionOriginal({ name }),
    keptAll: t.value.decisionKeptAll
  }
}

function keep(set: VersionSet, frame: VersionFrame) {
  if (!keepVersion(store, set, frame.id, labels())) return
  toast.info(t.value.kept({ name: frame.label, page: t.value.discardedPage }), {
    label: t.value.undo,
    run: () => store.undoAction()
  })
}

function keepAll(set: VersionSet) {
  keepAllVersions(store, set, labels())
  toast.info(t.value.keptAll)
}

function dismiss(set: VersionSet) {
  updateVersionSet(store, set.id, { status: 'decided' })
}

/** The mix being described: the versions picked and what is taken from them. */
const mixPicked = ref<string[]>([])
const mixWish = ref('')
const mixOpen = ref<string | null>(null)

function openMix(set: VersionSet, open: boolean) {
  mixOpen.value = open ? set.id : null
  if (open) {
    mixPicked.value = liveFrames(store, set)
      .slice(0, 2)
      .map((frame) => frame.id)
    mixWish.value = ''
  }
}

function togglePick(id: string) {
  mixPicked.value = mixPicked.value.includes(id)
    ? mixPicked.value.filter((picked) => picked !== id)
    : [...mixPicked.value, id]
}

const canMix = computed(() => mixPicked.value.length >= 2 && mixWish.value.trim().length > 0)

function sendMix(set: VersionSet) {
  if (!canMix.value) return
  queueVersionJob({
    kind: 'mix',
    store,
    setId: set.id,
    frameIds: [...mixPicked.value],
    wish: mixWish.value
  })
  mixOpen.value = null
}

function handleMixKey(event: KeyboardEvent, set: VersionSet) {
  if (event.code !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  sendMix(set)
}
</script>

<template>
  <div :class="ui.layer()">
    <div
      v-for="bar in bars"
      :key="bar.set.id"
      :class="ui.bar()"
      role="toolbar"
      :aria-label="bar.set.request"
      data-slot="version-bar"
      :data-status="bar.set.status"
      :style="{ left: `${bar.left}px`, top: `${bar.top}px` }"
      @pointerdown.stop
    >
      <template v-if="bar.set.status === 'working'">
        <span :class="ui.status()" role="status">
          <icon-hugeicons-loading-03 :class="ui.spinner()" aria-hidden="true" />
          {{
            bar.set.kind === 'states'
              ? t.writingStates
              : t.writing({ count: bar.set.frames.length })
          }}
        </span>
      </template>
      <template v-else>
        <Tip v-for="frame in bar.frames" :key="frame.id" :label="t.keepFull({ name: frame.label })">
          <button
            type="button"
            :class="[ui.button(), ui.keep()]"
            data-slot="version-keep"
            @click="keep(bar.set, frame)"
          >
            {{ t.keep({ letter: frame.letter }) }}
          </button>
        </Tip>
        <span :class="ui.separator()" aria-hidden="true" />
        <button
          type="button"
          :class="ui.button()"
          data-slot="version-keep-all"
          @click="keepAll(bar.set)"
        >
          {{ t.keepAll }}
        </button>
        <PopoverRoot
          v-if="bar.frames.length >= 2"
          :open="mixOpen === bar.set.id"
          @update:open="openMix(bar.set, $event)"
        >
          <PopoverTrigger :class="ui.button()" data-slot="version-mix">
            <icon-hugeicons-shuffle class="size-3.5" aria-hidden="true" />
            {{ t.mix }}
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent side="bottom" :side-offset="8" :class="ui.mix()">
              <p :class="ui.mixTitle()">{{ t.mixTitle }}</p>
              <div class="flex flex-col gap-1.5">
                <span :class="ui.mixLabel()">{{ t.mixPick }}</span>
                <div :class="ui.mixChips()">
                  <button
                    v-for="frame in bar.frames"
                    :key="frame.id"
                    type="button"
                    :class="ui.mixChip()"
                    :aria-pressed="mixPicked.includes(frame.id)"
                    :data-state="mixPicked.includes(frame.id) ? 'on' : 'off'"
                    @click="togglePick(frame.id)"
                  >
                    {{ frame.label }}
                  </button>
                </div>
              </div>
              <label class="flex flex-col gap-1.5">
                <span :class="ui.mixLabel()">{{ t.mixWish }}</span>
                <textarea
                  v-model="mixWish"
                  :class="ui.mixField()"
                  :placeholder="t.mixPlaceholder"
                  data-slot="version-mix-wish"
                  @keydown="handleMixKey($event, bar.set)"
                />
              </label>
              <button
                type="button"
                :class="ui.mixSend()"
                :disabled="!canMix"
                data-slot="version-mix-send"
                @click="sendMix(bar.set)"
              >
                {{ t.mixSend }}
              </button>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <Tip :label="t.dismiss">
          <button
            type="button"
            :class="ui.close()"
            :aria-label="t.dismiss"
            @click="dismiss(bar.set)"
          >
            <icon-hugeicons-cancel-01 :class="ui.closeIcon()" aria-hidden="true" />
          </button>
        </Tip>
      </template>
    </div>
  </div>
</template>
