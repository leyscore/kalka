<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { ref } from 'vue'

import { useMediaMessages } from '@kalka/vue'

import type { ExampleImage } from '@/app/editor/generate/dialog'
import { exampleOf, MOST_EXAMPLES } from '@/app/editor/generate/examples'
import { exampleImages } from '@/theme/generate'

/** The images a new one takes after, shown small, with a place to add another. */
const examples = defineModel<ExampleImage[]>({ required: true })
const media = useMediaMessages()
const ui = exampleImages()
const unreadable = ref(false)

const { open, onChange } = useFileDialog({
  accept: 'image/png,image/jpeg,image/webp',
  multiple: true,
  reset: true
})
onChange(async (files) => {
  const added = await Promise.allSettled(
    Array.from(files ?? []).map(async (file) =>
      exampleOf(new Uint8Array(await file.arrayBuffer()), file.name)
    )
  )
  unreadable.value = added.some(({ status }) => status === 'rejected')
  const read = added.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  examples.value = [...examples.value, ...read].slice(0, MOST_EXAMPLES)
})

function remove(id: string) {
  examples.value = examples.value.filter((example) => example.id !== id)
}
</script>

<template>
  <div :class="ui.root()" data-test-id="generate-examples">
    <p :class="ui.heading()">{{ media.exampleImages }}</p>
    <ul :class="ui.list()">
      <li v-for="{ id, name, url } in examples" :key="id" :class="ui.item()">
        <img :src="url" :alt="name" :class="ui.image()" />
        <button
          type="button"
          :class="ui.remove()"
          :aria-label="media.removeExample({ name })"
          @click="remove(id)"
        >
          <icon-hugeicons-cancel-01 aria-hidden="true" class="size-3" />
        </button>
      </li>
      <li v-if="examples.length < MOST_EXAMPLES">
        <button type="button" :class="ui.add()" data-test-id="generate-add-example" @click="open()">
          <icon-hugeicons-image-add-01 aria-hidden="true" class="size-4" />
          {{ media.addExample }}
        </button>
      </li>
    </ul>
    <p v-if="unreadable" role="alert" class="text-xs text-error">{{ media.exampleUnreadable }}</p>
  </div>
</template>
