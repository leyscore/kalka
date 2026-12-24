<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { useI18n } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { useTokensPanel } from '@/components/variables/useTokensPanel'
import { tokensStart } from '@/theme/tokens/panel'

/** A document without variables yet: what they are for, and three ways to begin. */
const { screens } = defineProps<{
  /** Whether the page has screens to find variables in. */
  screens: boolean
}>()
const emit = defineEmits<{ import: []; fromScreens: [] }>()

const { variables: messages } = useI18n()
const { addCollection } = useTokensPanel()
const classes = slotClasses(tv(tokensStart)())
</script>

<template>
  <div :class="classes.root" data-test-id="variables-start">
    <div>
      <h2 :class="classes.title">{{ messages.startTitle }}</h2>
      <p :class="classes.hint">{{ messages.startHint }}</p>
    </div>
    <div :class="classes.cards">
      <button
        type="button"
        :class="classes.card"
        :disabled="!screens"
        data-test-id="variables-from-screens"
        @click="emit('fromScreens')"
      >
        <icon-hugeicons-magic-wand-01 :class="classes.cardIcon" aria-hidden="true" />
        <span :class="classes.cardTitle">{{ messages.startFromScreens }}</span>
        <span :class="classes.cardHint">{{ messages.startFromScreensHint }}</span>
      </button>
      <button
        type="button"
        :class="classes.card"
        data-test-id="variables-import-tokens"
        @click="emit('import')"
      >
        <icon-hugeicons-file-input :class="classes.cardIcon" aria-hidden="true" />
        <span :class="classes.cardTitle">{{ messages.startFromFile }}</span>
        <span :class="classes.cardHint">{{ messages.startFromFileHint }}</span>
      </button>
      <button
        type="button"
        :class="classes.card"
        data-test-id="variables-create-collection"
        @click="addCollection()"
      >
        <icon-hugeicons-plus :class="classes.cardIcon" aria-hidden="true" />
        <span :class="classes.cardTitle">{{ messages.startFromScratch }}</span>
        <span :class="classes.cardHint">{{ messages.startFromScratchHint }}</span>
      </button>
    </div>
  </div>
</template>
