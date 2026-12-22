<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { ref, watch } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { useReferenceLibraries } from '@/app/integrations/mcp/libraries'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { attachMenu } from '@/theme/references/libraries'

import LibraryList from './LibraryList.vue'

/** What a message can carry: an image, a website by its link, and where the agent finds more. */
const { disabled = false, full = false } = defineProps<{
  disabled?: boolean
  /** No room for one more image. */
  full?: boolean
}>()
const emit = defineEmits<{ image: []; site: [address: string] }>()
defineSlots<{
  /** What a message can carry only from an open document, as rows like the others. */
  canvas?(row: { choice: string; icon: string; close: () => void }): unknown
}>()
const open = defineModel<boolean>('open', { default: false })

const t = useAIMessages()
const ui = attachMenu()
const popover = usePopoverUI({ content: ui.content() })
const { libraries, connect, turn, refresh } = useReferenceLibraries()

const naming = ref(false)
const address = ref('')
const wrong = ref(false)

watch(open, (shown) => {
  naming.value = false
  address.value = ''
  wrong.value = false
  // A library may have been signed in to from Settings since.
  if (shown) void refresh()
})

function chooseImage() {
  open.value = false
  emit('image')
}

function addSite() {
  const typed = address.value.trim()
  const link = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
  wrong.value = !link || !/^https?:$/.test(link.protocol) || !link.hostname.includes('.')
  if (!link || wrong.value) return
  open.value = false
  emit('site', link.href)
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <IconButton size="sm" data-test-id="chat-attach" :label="t.attach" :disabled="disabled">
        <icon-hugeicons-plus :class="ui.trigger()" />
      </IconButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="start"
        side="top"
        :aria-label="t.attach"
        :class="popover.content"
        :collision-padding="8"
        :side-offset="6"
        data-test-id="chat-attach-menu"
      >
        <button type="button" :class="ui.choice()" :disabled="full" @click="chooseImage">
          <icon-hugeicons-image-plus :class="ui.icon()" aria-hidden="true" />
          {{ t.attachImage }}
        </button>
        <form v-if="naming" :class="ui.site()" @submit.prevent="addSite">
          <div :class="ui.siteLine()">
            <AppInput
              v-model="address"
              autofocus
              placeholder="https://"
              :aria-label="t.attachSiteAddress"
              :class="ui.siteField()"
              :state="wrong ? 'invalid' : 'idle'"
            />
            <AppButton type="submit" variant="soft">{{ t.attachSiteAdd }}</AppButton>
          </div>
          <p v-if="wrong" :class="ui.siteWrong()" role="alert">{{ t.attachSiteWrong }}</p>
        </form>
        <button v-else type="button" :class="ui.choice()" @click="naming = true">
          <icon-hugeicons-link-01 :class="ui.icon()" aria-hidden="true" />
          {{ t.attachSite }}
        </button>
        <slot name="canvas" :choice="ui.choice()" :icon="ui.icon()" :close="() => (open = false)" />
        <div :class="ui.line()" role="separator" />
        <p :class="ui.heading()">{{ t.attachLibraries }}</p>
        <LibraryList :libraries="libraries" place="menu" @connect="connect" @turn="turn" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
