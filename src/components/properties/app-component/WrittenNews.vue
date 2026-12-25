<script setup lang="ts">
import { computed } from 'vue'

import { useAppComponentsMessages } from '@kalka/vue'

import { changedWords, type PlacedState } from '@/app/app-components'
import { appComponent } from '@/theme/app-components/section'

/** What the last edit wrote in the app's files, or why it wrote nothing. */
const { news } = defineProps<{ news: PlacedState }>()

const words = useAppComponentsMessages()
const classes = appComponent()
const lines = computed(() =>
  news.lines.map(({ file, line, before, after }) => ({
    ...changedWords(before, after),
    place: words.value.written({ file: file.split('/').at(-1) ?? file, line: String(line) })
  }))
)
</script>

<template>
  <div
    v-if="news.notWritten || lines.length > 0"
    role="status"
    data-test-id="app-component-news"
    :class="classes.news()"
  >
    <p v-if="news.notWritten" :class="classes.problem()">{{ words[news.notWritten] }}</p>
    <template v-for="line in lines" v-else :key="line.place">
      <p :class="classes.diff()">
        <span v-if="line.old" :class="classes.old()">{{ line.old }}</span>
        <span v-if="line.fresh" :class="classes.fresh()">{{ line.fresh }}</span>
      </p>
      <p :class="classes.place()">
        <icon-hugeicons-tick-02 :class="classes.placeGlyph()" />
        {{ line.place }}
      </p>
    </template>
  </div>
</template>
