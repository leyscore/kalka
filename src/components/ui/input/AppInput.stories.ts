import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref, useTemplateRef } from 'vue'
import IconSearch from '~icons/hugeicons/search-01'
import IconX from '~icons/hugeicons/x'

import { stage } from '@/components/ui/story'

import AppButton from '../button/AppButton.vue'
import IconButton from '../button/IconButton.vue'
import AppInput from './AppInput.vue'

/** What the field exposes to its owner. */
interface Field {
  focus(): void
  select(): void
}

/**
 * A plain field, a search field with an icon on each edge (the clear button appears once there
 * is text), the methods the field exposes, and a disabled field. The e2e suite screenshots it.
 */
const meta = {
  title: 'Design System/Inputs/Input',
  render: () => ({
    components: { AppInput, AppButton, IconButton, IconSearch, IconX },
    setup() {
      const query = ref('')
      const field = useTemplateRef<Field>('field')
      return {
        query,
        text: ref('Editable text'),
        clear() {
          query.value = ''
          field.value?.focus()
        },
        focus: () => field.value?.focus(),
        select: () => field.value?.select()
      }
    },
    template: `<div class="flex max-w-sm flex-col gap-4 bg-panel p-6">
      <AppInput v-model="text" aria-label="Plain input" />
      <AppInput ref="field" v-model="query" type="search" name="search" aria-label="Search files" placeholder="Search files…" density="comfortable">
        <template #leading><IconSearch class="size-4" /></template>
        <template v-if="query" #trailing><IconButton label="Clear search" @click="clear"><IconX class="size-4" /></IconButton></template>
      </AppInput>
      <AppButton @click="focus">Focus search</AppButton>
      <AppButton @click="select">Select search text</AppButton>
      <AppInput v-model="text" aria-label="Disabled input" disabled><template #leading><IconSearch class="size-4" /></template></AppInput>
    </div>`
  })
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** A trailing slot that comes and goes as you type must not cost the field its focus. */
export const ConditionalTrailing: Story = {
  render: stage(
    { AppInput, IconButton, IconX },
    `<AppInput v-model="value" aria-label="Conditional trailing input">
      <template v-if="value" #trailing><IconButton label="Clear" @click="value = ''"><IconX class="size-4" /></IconButton></template>
    </AppInput>`,
    () => ({ value: ref('') })
  )
}

export const Default: Story = {}
