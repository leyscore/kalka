<script setup lang="ts">
import { ref } from 'vue'

import { useCollaborationMessages, useCommonMessages } from '@kalka/vue'

import SubmitField from '@/components/ui/input/SubmitField.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { slotClasses } from '@/components/ui/styles'
import { roomLinks } from '@/theme/collaboration/room'

/** "You'll appear as Teal Fox" and Change: the name others will see, and a small form to set it. */
const { name } = defineProps<{ name: string }>()
const emit = defineEmits<{ rename: [name: string] }>()

const messages = useCollaborationMessages()
const common = useCommonMessages()
const classes = slotClasses(roomLinks({ place: 'screen' }))
const form = usePopoverUI({ content: 'z-50 flex w-64 flex-col gap-2 p-3' })

const open = ref(false)
const draft = ref('')

/** The form starts from the current name, and keeps what was typed while it fades out. */
function toggle(show: boolean): void {
  if (show) draft.value = name
  open.value = show
}

function save(): void {
  const typed = draft.value.trim()
  if (typed && typed !== name) emit('rename', typed)
  toggle(false)
}
</script>

<template>
  <p data-test-id="room-name-line" :class="classes.root">
    <span>{{ messages.appearsAs({ name }) }}</span>
    <AppPopover :open="open" :offset="6" :surface="form.content" @update:open="toggle">
      <template #trigger>
        <button type="button" data-test-id="room-name-change" :class="classes.link">
          {{ messages.changeName }}
        </button>
      </template>
      <label for="room-name-input" class="text-xs text-muted">{{ messages.yourName }}</label>
      <SubmitField
        id="room-name-input"
        v-model="draft"
        autofocus
        data-test-id="room-name-input"
        :action="common.save"
        @submit="save"
      />
    </AppPopover>
  </p>
</template>
