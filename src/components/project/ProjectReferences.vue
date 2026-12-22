<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'

import type { ProjectReference } from '@kalka/scene-graph'
import { useProjectMessages } from '@kalka/vue'

import { useImageDrop } from '@/components/chat/input/useImageDrop'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useFocusOnShow } from '@/components/ui/input/useFocusOnShow'
import { projectPanel } from '@/theme/panel/project'

import ProjectReferenceTile from './ProjectReferenceTile.vue'
import ProjectUndo from './ProjectUndo.vue'

/**
 * References as tiles: sites opened by their link, images dropped here, links added by hand.
 * A site shows its artboard, a link opens in the browser.
 */
const {
  references,
  imageBytes,
  removed = false,
  rejected = false
} = defineProps<{
  references: readonly ProjectReference[]
  imageBytes: (hash: string) => Uint8Array | undefined
  /** A reference was just removed and can be put back. */
  removed?: boolean
  /** A dropped file was not an image Kalka keeps. */
  rejected?: boolean
}>()
const emit = defineEmits<{
  link: [typed: string, done: (accepted: boolean) => void]
  images: [files: File[]]
  open: [id: string]
  remove: [id: string]
  undo: []
}>()

const m = useProjectMessages()
const styles = projectPanel()
const zone = useTemplateRef<HTMLElement>('zone')
const { dragging } = useImageDrop(zone, {
  enabled: true,
  onImages: (files) => emit('images', files)
})

const adding = ref(false)
const typed = ref('')
const invalid = ref(false)
useFocusOnShow(useTemplateRef<HTMLInputElement>('link'))

function submit(): void {
  emit('link', typed.value, (accepted) => {
    invalid.value = !accepted
    if (!accepted) return
    typed.value = ''
    adding.value = false
  })
}
</script>

<template>
  <section
    ref="zone"
    :class="[styles.group(), styles.drop()]"
    :data-dragging="dragging || undefined"
    data-test-id="project-references"
  >
    <h4 :class="styles.heading()">
      <icon-hugeicons-image-01 class="size-3" />
      {{ m.references }}
      <span v-if="references.length" :class="styles.count()">{{ references.length }}</span>
      <IconButton
        :label="m.addLink"
        data-test-id="project-reference-add"
        :class="styles.add()"
        @click="adding = !adding"
      >
        <icon-hugeicons-plus-sign class="size-3" />
      </IconButton>
    </h4>
    <ProjectUndo v-if="removed" :text="m.referenceRemoved" @undo="emit('undo')" />
    <form v-if="adding" :class="styles.composer()" @submit.prevent="submit">
      <icon-hugeicons-link-01 class="size-3 shrink-0" />
      <input
        ref="link"
        v-model="typed"
        inputmode="url"
        data-test-id="project-reference-input"
        :aria-label="m.addLink"
        :aria-invalid="invalid || undefined"
        :placeholder="m.linkPlaceholder"
        :class="styles.composerInput()"
        @keydown.esc="adding = false"
        @input="invalid = false"
      />
      <button v-if="typed.trim()" type="submit" :class="styles.pill()">{{ m.add }}</button>
    </form>
    <p v-if="invalid" role="alert" :class="styles.error()">{{ m.invalidLink }}</p>
    <p v-if="rejected" role="alert" :class="styles.error()">{{ m.notAnImage }}</p>
    <template v-if="references.length === 0">
      <p :class="styles.hint()">{{ dragging ? m.dropImage : m.referencesEmpty }}</p>
      <button
        v-if="!adding"
        type="button"
        :class="[styles.pill(), styles.agent()]"
        @click="adding = true"
      >
        <icon-hugeicons-link-01 class="size-3" />
        {{ m.addLink }}
      </button>
    </template>
    <div v-else :class="styles.grid()">
      <ProjectReferenceTile
        v-for="reference in references"
        :key="reference.id"
        :reference="reference"
        :bytes="reference.imageHash ? imageBytes(reference.imageHash) : undefined"
        @open="emit('open', reference.id)"
        @remove="emit('remove', reference.id)"
      />
    </div>
  </section>
</template>
