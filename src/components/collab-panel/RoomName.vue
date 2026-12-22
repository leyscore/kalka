<script setup lang="ts">
import { nextTick, ref, useTemplateRef } from 'vue'

import { usePresenceSelf } from '@/components/presence/self'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { slotClasses } from '@/components/ui/styles'
import { personPicture } from '@/theme/collaboration/people'
import { sharePanel } from '@/theme/collaboration/share'

import { useCollabPanelContext } from './context'

/** How others see you in a room, and the field to change it. */
const { inputId } = defineProps<{ inputId: string }>()

const panel = useCollabPanelContext()
const self = usePresenceSelf()
const classes = slotClasses(sharePanel())

const editing = ref(false)
const field = useTemplateRef<HTMLElement>('field')

async function edit(): Promise<void> {
  editing.value = true
  await nextTick()
  field.value?.querySelector('input')?.focus()
}

function save(): void {
  panel.saveName()
  editing.value = false
}
</script>

<template>
  <div ref="field" :class="classes.self">
    <img :class="personPicture({ size: 'md' })" :src="self.picture" alt="" draggable="false" />
    <AppInput
      v-if="editing"
      :id="inputId"
      v-model="panel.nameDraft"
      class="min-w-0 flex-1"
      :aria-label="panel.messages.yourName"
      :placeholder="panel.state.localName"
      data-test-id="collab-name-input"
      @enter="save"
      @change="save"
    />
    <template v-else>
      <span :class="classes.selfName">
        {{ panel.messages.appearsAs({ name: panel.state.localName }) }}
      </span>
      <AppButton data-test-id="collab-change-name" @click="edit">
        {{ panel.messages.changeName }}
      </AppButton>
    </template>
  </div>
</template>
