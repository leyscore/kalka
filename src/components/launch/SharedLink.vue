<script setup lang="ts">
import { useLaunchMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { launchPreviewTheme } from '@/theme/launch'

/** A link to a page as messengers and social networks show it, whose picture can be changed. */
const { host, title, description, image, isPicked } = defineProps<{
  host: string
  title: string
  description: string
  image?: string
  /** Whether its picture was chosen, and is not the top of the page. */
  isPicked: boolean
}>()
const emit = defineEmits<{ pick: []; remove: [] }>()
const messages = useLaunchMessages()
const ui = launchPreviewTheme()
</script>

<template>
  <figure :class="ui.root()" data-slot="launch-link">
    <figcaption :class="ui.caption()">{{ messages.inSharedLink }}</figcaption>
    <div :class="ui.card()">
      <div class="relative">
        <img v-if="image" :src="image" alt="" :class="ui.image()" />
        <div v-else :class="ui.image()" />
        <div role="group" :aria-label="messages.shareImage" :class="ui.imageActions()">
          <AppButton v-if="isPicked" :class="ui.imageAction()" @click="emit('remove')">
            {{ messages.remove }}
          </AppButton>
          <AppButton :class="ui.imageAction()" data-slot="launch-pick" @click="emit('pick')">
            {{ messages.choose }}
          </AppButton>
        </div>
      </div>
      <div :class="ui.link()">
        <span :class="ui.address()">{{ host }}</span>
        <span :class="ui.linkTitle()">{{ title }}</span>
        <span v-if="description" :class="ui.linkText()">{{ description }}</span>
      </div>
    </div>
  </figure>
</template>
