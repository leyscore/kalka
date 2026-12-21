<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { ToolChange } from '@/app/ai/tools/changes/types'
import CodeViewer from '@/components/code-editor/LazyCodeViewer.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatToolTheme } from '@/theme/chat/tool'
import splitterTheme from '@/theme/splitter'

/** What an edit changed: the layers' picture before and after, then their structure. */
const { change } = defineProps<{ change: ToolChange }>()

const t = useAIMessages()
const classes = slotClasses(chatToolTheme())
const split = slotClasses(tv(splitterTheme)({ direction: 'horizontal' }), {
  divider: classes.compareDivider
})

const pictures = computed(() => change.images)
const before = useObjectUrl(() => pictures.value?.before)
const after = useObjectUrl(() => pictures.value?.after)
const marked = useObjectUrl(() => pictures.value?.highlight)
const sides = computed(() => [
  { side: 'before' as const, url: before.value, label: t.value.changeBefore },
  { side: 'after' as const, url: after.value, label: t.value.changeAfter }
])
const frame = computed(() => {
  const { width = 0, height = 0 } = pictures.value ?? {}
  return height > 0 ? { aspectRatio: `${width} / ${height}` } : undefined
})

/** Shows the changed pixels over the faded result instead of the before and after split. */
const highlighting = ref(false)

/** How much of the picture changed, with a decimal while it is small. */
const extent = computed(() => {
  const ratio = pictures.value?.changedRatio ?? 0
  if (ratio <= 0) return t.value.noVisibleChange
  const percent = ratio < 0.001 ? '<0.1' : (ratio * 100).toFixed(ratio < 0.1 ? 1 : 0)
  return t.value.changedPixels({ percent })
})
</script>

<template>
  <div data-slot="chat-tool-change" :class="classes.change">
    <template v-if="before || after">
      <div :class="classes.changeHeader">
        <span :class="classes.changeExtent">{{ extent }}</span>
        <IconButton
          v-if="marked"
          data-slot="chat-tool-change-highlight"
          :label="t.changeHighlight"
          :active="highlighting"
          :aria-pressed="highlighting"
          @click="highlighting = !highlighting"
        >
          <icon-hugeicons-highlighter :class="classes.changeIcon" />
        </IconButton>
      </div>
      <div
        data-slot="chat-tool-change-images"
        :class="classes.compare"
        :style="frame"
        :data-mode="highlighting ? 'highlight' : 'compare'"
      >
        <template v-if="highlighting">
          <img v-if="after" :src="after" :alt="t.changeAfter" :class="classes.compareImage" />
          <img alt="" :src="marked" :class="classes.compareImage" />
        </template>
        <SplitterGroup v-else direction="horizontal" :class="classes.compareSplit">
          <template v-for="{ side, url, label } in sides" :key="side">
            <SplitterResizeHandle
              v-if="side === 'after'"
              :class="split.handle"
              :aria-label="t.changeSplit"
            >
              <div :class="split.divider" />
            </SplitterResizeHandle>
            <SplitterPanel :class="classes.comparePanel" :default-size="50">
              <img
                v-if="url"
                :src="url"
                :alt="label"
                :class="side === 'before' ? classes.compareBefore : classes.compareAfter"
              />
              <span :class="classes.compareLabel" :data-side="side">{{ label }}</span>
            </SplitterPanel>
          </template>
        </SplitterGroup>
      </div>
    </template>
    <CodeViewer
      language="design-jsx"
      :label="t.changeStructure"
      :original="change.jsx.before"
      :code="change.jsx.after"
    />
  </div>
</template>
