<script setup lang="ts">
import { computed } from 'vue'

import type { AgentQuestionImage } from '@kalka/core/figma-api'
import { useI18n } from '@kalka/vue'

import { islandsOn } from '@/app/shell/workspace/layout'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { foundScreensTheme } from '@/theme/chat/found-screens'

/**
 * The pictures of an agent's question, in large over the canvas: the person touches those that
 * speak to them, then the agent draws from them or looks for others.
 */
const { question, agent, images, picked } = defineProps<{
  question: string
  /** Who asks, when it has a name: its face shows beside the question. */
  agent: string | null
  images: readonly AgentQuestionImage[]
  /** The addresses of the pictures picked so far. */
  picked: readonly string[]
  sending: boolean
}>()
const emit = defineEmits<{
  pick: [image: AgentQuestionImage]
  broken: [image: AgentQuestionImage]
  use: []
  others: []
  close: []
}>()

const { ai } = useI18n()
const ui = computed(() => foundScreensTheme({ islands: islandsOn.value }))
const isPicked = (image: AgentQuestionImage) => picked.includes(image.url)
</script>

<template>
  <section
    :class="ui.root()"
    :aria-label="question"
    data-test-id="found-screens"
    @keydown.esc.stop="emit('close')"
    @pointerdown.stop
  >
    <header :class="ui.header()">
      <AgentCreature v-if="agent" :seed="agent" :class="ui.creature()" />
      <h2 :class="ui.title()">{{ question }}</h2>
      <span :class="ui.count()">{{ ai.screensFound({ count: images.length }) }}</span>
      <IconButton :class="ui.close()" :label="ai.screensInChat" @click="emit('close')">
        <icon-hugeicons-cancel-01 class="size-4" />
      </IconButton>
    </header>
    <div :class="ui.screens()" role="group" :aria-label="question">
      <button
        v-for="image in images"
        :key="image.url"
        type="button"
        :class="ui.screen()"
        :aria-label="image.label"
        :aria-pressed="isPicked(image)"
        :data-state="isPicked(image) ? 'on' : 'off'"
        data-test-id="found-screen"
        @click="emit('pick', image)"
      >
        <span :class="ui.picture()">
          <img
            :src="image.url"
            alt=""
            referrerpolicy="no-referrer"
            :class="ui.image()"
            @error="emit('broken', image)"
          />
          <span v-if="isPicked(image)" :class="ui.badge()">
            <icon-hugeicons-tick-02 :class="ui.badgeIcon()" aria-hidden="true" />
          </span>
        </span>
        <span :class="ui.words()">
          <span :class="ui.name()">{{ image.label }}</span>
          <span v-if="image.credit" :class="ui.source()">{{ image.credit }}</span>
        </span>
      </button>
    </div>
    <footer :class="ui.bar()">
      <span :class="ui.picked()" role="status">
        {{ ai.referencesPicked({ count: picked.length }) }}
      </span>
      <AppButton size="sm" variant="soft" :disabled="sending" @click="emit('others')">
        {{ ai.screensOthers }}
      </AppButton>
      <AppButton
        size="sm"
        variant="solid"
        color="primary"
        :disabled="picked.length === 0"
        :loading="sending"
        data-test-id="found-screens-use"
        @click="emit('use')"
      >
        {{ ai.screensUse }}
      </AppButton>
    </footer>
  </section>
</template>
