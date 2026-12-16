<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { computed } from 'vue'

import type { ProjectReference } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { projectPanel } from '@/theme/panel/project'

/** One reference: its picture, or the site's address, with its name under it. */
const { reference, bytes } = defineProps<{
  reference: ProjectReference
  /** The image's bytes, from the document's images, when the reference is an image. */
  bytes?: Uint8Array
}>()
const emit = defineEmits<{ open: []; remove: [] }>()

const m = useProjectMessages()
const styles = projectPanel()
const blob = computed(() => (bytes ? new Blob([Uint8Array.from(bytes)]) : undefined))
const src = useObjectUrl(blob)
const tip = computed(() => reference.url ?? reference.title)
</script>

<template>
  <div :class="styles.tile()" data-slot="project-reference" :data-kind="reference.kind">
    <Tip :label="tip" side="top">
      <button
        type="button"
        :aria-label="reference.title"
        class="flex min-h-0 flex-1 cursor-pointer flex-col text-left outline-none"
        @click="emit('open')"
      >
        <img v-if="src" :src="src" alt="" :class="styles.tileImage()" />
        <span v-else :class="styles.tileSite()">
          <icon-hugeicons-globe-02 v-if="reference.kind === 'site'" class="size-4" />
          <icon-hugeicons-link-01 v-else class="size-4" />
        </span>
        <span :class="styles.tileCaption()">{{ reference.title }}</span>
      </button>
    </Tip>
    <IconButton :label="m.removeReference" :class="styles.tileRemove()" @click="emit('remove')">
      <icon-hugeicons-cancel-01 class="size-3" />
    </IconButton>
  </div>
</template>
