<script setup lang="ts">
import { computed } from 'vue'

import type { Editor } from '@kalka/core/editor'
import { useAIMessages, useSelectionState, useVersionsMessages } from '@kalka/vue'

import type { ReferencedNode } from '@/app/ai/chat/context'
import { versionCount } from '@/app/ai/versions/requests'
import ChatNodePreview from '@/components/chat/ChatNodePreview.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatComposerTheme } from '@/theme/chat/composer'

/**
 * What the message carries, as chips that come off with a click: the layers it is about, and the
 * versions asked for. A selection it is not about yet waits as an outlined chip, one click from it.
 */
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
const versionTexts = useVersionsMessages()
const classes = slotClasses(chatComposerTheme())
const { selectedIds } = useSelectionState()

const several = computed(() => versions && versionCount.value > 1)
/** The selection the message is not about yet, by its name or by how many layers it is. */
const offered = computed(() => {
  if (!canPoint || pointed || busy) return ''
  const [id] = selectedIds.value
  if (selectedIds.value.size > 1) return t.value.selectedLayers(selectedIds.value.size)
  const layer = id === undefined ? undefined : editor.graph.getNode(id)
  return layer?.name || layer?.type || ''
})
const shown = computed(() => layers.length > 0 || several.value || offered.value !== '')
</script>

<template>
  <div v-if="shown" data-slot="chat-about" :class="classes.about">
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
    <Tip v-if="offered" :label="t.addSelectionContext" as-child>
      <button
        type="button"
        data-slot="chat-add-selection-context"
        :class="classes.aboutOffer"
        @click="emit('point')"
      >
        <icon-hugeicons-plus aria-hidden="true" :class="classes.aboutChipIcon" />
        <span :class="classes.aboutChipLabel">{{ offered }}</span>
      </button>
    </Tip>
    <span v-if="several" data-slot="chat-versions-chip" :class="classes.aboutChip">
      <icon-hugeicons-layers-01 aria-hidden="true" :class="classes.aboutChipIcon" />
      <span :class="classes.aboutChipLabel">{{ versionTexts.count({ count: versionCount }) }}</span>
      <button
        type="button"
        :class="classes.aboutRemove"
        :aria-label="t.oneVersion"
        @click="versionCount = 1"
      >
        <icon-hugeicons-x aria-hidden="true" :class="classes.aboutRemoveIcon" />
      </button>
    </span>
  </div>
</template>
