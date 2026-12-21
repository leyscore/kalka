<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import { useCollaborationMessages, useCommonMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { slotClasses } from '@/components/ui/styles'
import { roomLinks } from '@/theme/collaboration/room'

/** "You'll appear as Teal Fox · Change": the name others will see, and a small form to set it. */
const { name } = defineProps<{ name: string }>()
const emit = defineEmits<{ rename: [name: string] }>()

const messages = useCollaborationMessages()
const common = useCommonMessages()
const classes = slotClasses(roomLinks({ place: 'screen' }))
const form = usePopoverUI({ content: 'z-50 flex w-64 flex-col gap-2 p-3' })

const open = ref(false)
const draft = ref('')
const typed = computed(() => draft.value.trim())

/** The form starts from the current name, and keeps what was typed while it fades out. */
function toggle(show: boolean): void {
  if (show) draft.value = name
  open.value = show
}

function save(): void {
  if (typed.value && typed.value !== name) emit('rename', typed.value)
  toggle(false)
}
</script>

<template>
  <p data-test-id="room-name-line" :class="classes.root">
    <span>{{ messages.appearsAs({ name }) }}</span>
    <span aria-hidden="true">·</span>
    <PopoverRoot :open="open" @update:open="toggle">
      <PopoverTrigger as-child>
        <button type="button" data-test-id="room-name-change" :class="classes.link">
          {{ messages.changeName }}
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent align="center" :side-offset="6" :class="form.content">
          <label for="room-name-input" class="text-xs text-muted">{{ messages.yourName }}</label>
          <div class="flex items-center gap-1.5">
            <AppInput
              id="room-name-input"
              v-model="draft"
              autofocus
              data-test-id="room-name-input"
              class="min-w-0 flex-1"
              @enter="save"
            />
            <AppButton variant="solid" color="primary" :disabled="!typed" @click="save">
              {{ common.save }}
            </AppButton>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
  </p>
</template>
