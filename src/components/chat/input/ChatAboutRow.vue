<script setup lang="ts">
import { computed } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { useAIMessages } from '@kalka/vue'

import type { ReferencedNode } from '@/app/ai/chat/context'
import ChatNodePreview from '@/components/chat/ChatNodePreview.vue'
import ChatVersionsSelect from '@/components/chat/ChatVersionsSelect.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatComposerTheme } from '@/theme/chat/composer'

/** What the message is about: the page, or the layers pointed at on the canvas. */
const {
  busy = false,
  canPoint = false,
  editor,
  layers,
  pointed = false,
  versions = false
} = defineProps<{
  editor: Editor
  layers: readonly ReferencedNode[]
  /** Whether the message is already about the whole selection. */
  pointed?: boolean
  /** Whether there is a selection to point at. */
  canPoint?: boolean
  busy?: boolean
  /** Whether several versions can be asked for. */
  versions?: boolean
}>()
const emit = defineEmits<{ point: []; remove: [layer: ReferencedNode] }>()

const t = useAIMessages()
const classes = slotClasses(chatComposerTheme())
const page = computed(() => editor.graph.getNode(editor.state.currentPageId)?.name ?? '')
</script>

<template>
  <div data-slot="chat-about" :class="classes.about">
    <span :class="classes.aboutLabel">{{ t.aboutLabel }}</span>
    <span :class="classes.aboutChips">
      <span
        v-for="layer in layers"
        :key="layer.id"
        data-slot="chat-context-chip"
        :class="classes.aboutChip"
      >
        <ChatNodePreview :layer-id="layer.id" :editor="editor" />
        <span :class="classes.aboutChipLabel">{{ layer.name || layer.type }}</span>
        <button
          type="button"
          :class="classes.aboutRemove"
          :aria-label="t.removeNodeContext"
          @click="emit('remove', layer)"
        >
          <icon-hugeicons-x aria-hidden="true" :class="classes.aboutRemoveIcon" />
        </button>
      </span>
      <span v-if="!layers.length" :class="classes.aboutChip">
        <icon-hugeicons-file-02 aria-hidden="true" :class="classes.aboutChipIcon" />
        <span :class="classes.aboutChipLabel">{{ t.aboutWholePage({ page }) }}</span>
      </span>
    </span>
    <ChatVersionsSelect v-if="versions" :disabled="busy" />
    <Tip :label="t.addSelectionContext" as-child>
      <button
        type="button"
        data-slot="chat-add-selection-context"
        :class="classes.point"
        :aria-label="t.pointOnCanvas"
        :aria-pressed="pointed"
        :data-state="pointed ? 'on' : 'off'"
        :disabled="busy || !canPoint"
        @click="emit('point')"
      >
        <icon-hugeicons-cursor-02 aria-hidden="true" :class="classes.pointIcon" />
        <span :class="classes.pointLabel">{{ t.pointOnCanvas }}</span>
      </button>
    </Tip>
  </div>
</template>
