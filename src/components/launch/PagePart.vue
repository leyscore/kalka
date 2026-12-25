<script setup lang="ts">
import { computed, ref } from 'vue'

import {
  SHOWN_LETTERS,
  type LaunchGap,
  type LaunchPage,
  type LaunchReadiness
} from '@kalka/core/io/formats/site'
import { useLaunchMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { pickForLaunch } from '@/app/editor/launch/dialog'
import { useLaunchPicture } from '@/app/editor/launch/pictures'
import { launchPartTheme } from '@/theme/launch'

import SearchResult from './SearchResult.vue'
import SharedLink from './SharedLink.vue'

/** One page as people meet it elsewhere, changed right there. Keyed by its page. */
const { icon, page, readiness } = defineProps<{
  page: LaunchPage
  readiness: LaunchReadiness
  icon?: string
}>()
const store = useEditorStore()
const messages = useLaunchMessages()
const ui = launchPartTheme()

/** What is being typed, which the previews follow before the document does. */
const title = ref(page.details.title ?? '')
const description = ref(page.details.description ?? '')
const shown = computed(() => ({
  title: title.value.trim() || page.defaultTitle,
  description: description.value.trim() || (page.defaultDescription ?? '')
}))

const origin = computed(() => readiness.origin ?? 'https://example.com')
const host = computed(() => new URL(origin.value).host)

const hintFor = computed((): Record<Exclude<LaunchGap, 'description-missing'>, string> => ({
  'title-repeated': messages.value.titleRepeated,
  'title-long': messages.value.titleLong({ count: SHOWN_LETTERS.title }),
  'description-long': messages.value.descriptionLong({ count: SHOWN_LETTERS.description })
}))
// The empty place of a missing description says so by itself.
const hints = computed(() =>
  page.gaps.flatMap((gap) => (gap === 'description-missing' ? [] : hintFor.value[gap]))
)

const picture = useLaunchPicture(store, () =>
  page.details.shareImage && store.graph.getNode(page.details.shareImage)
    ? { layerId: page.details.shareImage, use: 'share' }
    : { layerId: page.id, use: 'page-top' }
)
</script>

<template>
  <div :class="ui.previews()" data-slot="launch-page">
    <SearchResult
      v-model:title="title"
      v-model:description="description"
      :default-title="page.defaultTitle"
      :default-description="page.defaultDescription"
      :hints="hints"
      :site-name="readiness.site.name ?? host"
      :address="origin + page.route"
      :icon="icon"
      @change-title="store.setPageDetails(page.id, { title })"
      @change-description="store.setPageDetails(page.id, { description })"
    />
    <SharedLink
      v-bind="shown"
      :host="host"
      :image="picture"
      :is-picked="page.details.shareImage !== undefined"
      @pick="pickForLaunch({ use: 'share', screenId: page.id, page: page.name })"
      @remove="store.setPageDetails(page.id, { shareImage: '' })"
    />
  </div>
</template>
