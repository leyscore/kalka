<script setup lang="ts">
import { useId } from 'vue'

import { useLaunchMessages } from '@kalka/vue'

import AppInput from '@/components/ui/input/AppInput.vue'
import { launchPreviewTheme } from '@/theme/launch'

/** The home page in the tab of a browser, whose address is written where a browser has it. */
const address = defineModel<string>('address', { required: true })
const { hint, icon, pageTitle } = defineProps<{
  pageTitle: string
  icon?: string
  /** What is wrong with the address. */
  hint?: string
}>()
const emit = defineEmits<{ change: [] }>()
const messages = useLaunchMessages()
const ui = launchPreviewTheme()
const hintId = useId()
</script>

<template>
  <figure :class="ui.root()" data-slot="launch-tab">
    <figcaption :class="ui.caption()">{{ messages.inTab }}</figcaption>
    <div :class="ui.window()">
      <div :class="ui.tabs()">
        <div :class="ui.tab()">
          <span :class="ui.tabIcon()">
            <img v-if="icon" :src="icon" alt="" :class="ui.iconPicture()" />
            <icon-hugeicons-globe-02 v-else class="size-3.5" aria-hidden="true" />
          </span>
          <span :class="ui.tabName()">{{ pageTitle }}</span>
        </div>
      </div>
      <div :class="ui.bar()">
        <AppInput
          v-model="address"
          placeholder="example.com"
          :aria-label="messages.address"
          :state="hint ? 'invalid' : 'idle'"
          :aria-describedby="hint ? hintId : undefined"
          data-property="launch-site-address"
          @change="emit('change')"
        />
      </div>
    </div>
    <p v-if="hint" :id="hintId" :class="ui.hint()" data-slot="launch-hint">{{ hint }}</p>
  </figure>
</template>
