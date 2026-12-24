import type { Meta, StoryObj } from '@storybook/vue3-vite'
import IconChevronRight from '~icons/hugeicons/chevron-right'
import IconFolder from '~icons/hugeicons/folder-01'
import IconPlug from '~icons/hugeicons/plug'

import { stage } from '@/components/ui/story'

import AppActionRow from './AppActionRow.vue'

const meta = {
  title: 'Design System/Lists/Action Row',
  component: AppActionRow,
  render: stage(
    { AppActionRow, IconChevronRight, IconFolder, IconPlug },
    `
      <div class="flex w-80 flex-col gap-2 bg-panel p-4">
        <AppActionRow>
          <template #leading><IconFolder class="size-4" /></template>
          Open a Kalka folder
          <template #description>~/Design/Marketing site</template>
          <template #trailing><IconChevronRight class="size-3.5" /></template>
        </AppActionRow>
        <AppActionRow>
          <template #leading><IconPlug class="size-4" /></template>
          A connection whose name is long enough to need the whole row
          <template #description>Its description wraps onto further lines rather than pushing the chevron out of the row.</template>
          <template #trailing><IconChevronRight class="size-3.5" /></template>
        </AppActionRow>
        <AppActionRow disabled>
          Import from a server
          <template #description>Sign in to a Kalka server first.</template>
        </AppActionRow>
      </div>
    `
  )
} satisfies Meta<typeof AppActionRow>

export default meta
export const Default: StoryObj<typeof meta> = {}
