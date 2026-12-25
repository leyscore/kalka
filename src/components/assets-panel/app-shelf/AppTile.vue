<script setup lang="ts">
import { useElementVisibility } from '@vueuse/core'
import { computed, useTemplateRef, watchEffect } from 'vue'

import { useAppComponentsMessages } from '@kalka/vue'

import {
  APP_COMPONENT_MIME,
  componentPicture,
  takePicture,
  type AppComponent
} from '@/app/app-components'
import Tip from '@/components/ui/overlay/Tip.vue'
import { appTile } from '@/theme/app-components/shelf'
import { motionStyles } from '@/theme/motion/styles'

/** One component of the app, as it looks there. A click or a drag puts it on the canvas. */
const { component } = defineProps<{ component: AppComponent }>()
const emit = defineEmits<{ place: [] }>()

const words = useAppComponentsMessages()
const classes = appTile()
const root = useTemplateRef('root')
/** Pictures are taken one by one, those in view first. */
const isInView = useElementVisibility(root)
const picture = computed(() => componentPicture(component.id))
const failure = computed(() => {
  const { value } = picture
  return value && 'failed' in value ? value.failed : null
})

watchEffect(() => {
  if (isInView.value) void takePicture(component)
})

function drag({ dataTransfer }: DragEvent) {
  if (!dataTransfer) return
  dataTransfer.setData(APP_COMPONENT_MIME, component.id)
  dataTransfer.effectAllowed = 'copy'
}
</script>

<template>
  <Tip :label="failure === null ? component.file : words.notDrawn">
    <button
      ref="root"
      type="button"
      draggable="true"
      data-test-id="app-component"
      :data-component="component.id"
      :class="classes.root()"
      @click="emit('place')"
      @dragstart="drag"
    >
      <span :class="classes.stage()">
        <img
          v-if="picture && 'source' in picture"
          :src="picture.source"
          :width="picture.width"
          :height="picture.height"
          :class="classes.picture()"
          alt=""
          draggable="false"
        />
        <icon-hugeicons-component v-else-if="picture" :class="classes.failed()" />
        <icon-hugeicons-component v-else :class="classes.failed({ class: motionStyles.pulse })" />
      </span>
      <span :class="classes.name()">{{ component.name }}</span>
    </button>
  </Tip>
</template>
