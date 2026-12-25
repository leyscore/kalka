<script setup lang="ts">
import { computed } from 'vue'

import { useLaunchMessages } from '@kalka/vue'

import { launchPreviewTheme } from '@/theme/launch'

import EditableLine from './EditableLine.vue'

/** A page as a search engine lists it, whose title and description are written in place. */
const title = defineModel<string>('title', { required: true })
const description = defineModel<string>('description', { required: true })
const { address, hints, siteName } = defineProps<{
  siteName: string
  /** Its whole address. */
  address: string
  /** What shows as long as nothing is written. */
  defaultTitle: string
  defaultDescription?: string
  /** What could be better in the words. */
  hints: string[]
  icon?: string
}>()
const emit = defineEmits<{ changeTitle: []; changeDescription: [] }>()
const messages = useLaunchMessages()
const ui = launchPreviewTheme()
/** Search results write the path as steps. */
const steps = computed(() =>
  address
    .replace(/\/$/, '')
    .split(/(?<!\/)\/(?!\/)/)
    .join(' › ')
)
</script>

<template>
  <figure :class="ui.root()" data-slot="launch-result">
    <figcaption :class="ui.caption()">{{ messages.onGoogle }}</figcaption>
    <div :class="[ui.card(), ui.result()]">
      <div :class="ui.source()">
        <span :class="ui.icon()">
          <img v-if="icon" :src="icon" alt="" :class="ui.iconPicture()" />
          <icon-hugeicons-globe-02 v-else class="size-3.5" aria-hidden="true" />
        </span>
        <div class="min-w-0">
          <p :class="ui.sourceName()">{{ siteName }}</p>
          <p :class="ui.address()">{{ steps }}</p>
        </div>
      </div>
      <EditableLine
        v-model="title"
        look="title"
        :label="messages.pageTitle"
        :placeholder="defaultTitle"
        data-property="launch-title"
        @change="emit('changeTitle')"
      />
      <EditableLine
        v-model="description"
        look="text"
        :label="messages.pageDescription"
        :placeholder="defaultDescription || messages.descriptionMissing"
        data-property="launch-description"
        @change="emit('changeDescription')"
      />
    </div>
    <p v-for="hint in hints" :key="hint" :class="ui.hint()" data-slot="launch-hint">{{ hint }}</p>
  </figure>
</template>
