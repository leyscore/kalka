import type { Meta, StoryObj } from '@storybook/vue3-vite'

import { stage } from '@/components/ui/story'

import DocumentEntry from './DocumentEntry.vue'

interface EntryArgs {
  name: string
  metadata: string
  view: 'grid' | 'list'
  disabled?: boolean
  badge?: string
}

/** One file of Home, alone, at the width a column of the grid gives it. */
const meta = {
  title: 'App/Home/Document Entry',
  component: DocumentEntry,
  args: { name: 'Bakery website', metadata: 'Edited yesterday', view: 'grid' },
  argTypes: { view: { control: 'inline-radio', options: ['grid', 'list'] } },
  render: stage(
    { DocumentEntry },
    `
      <div class="max-w-sm bg-panel p-4 text-surface">
        <DocumentEntry v-bind="args" />
      </div>
    `
  )
} satisfies Meta<EntryArgs>

const longName = 'Bakery website, second round with the photos of the new shop and the winter menu'
const draft = { name: 'Untitled', badge: 'Draft' }

export default meta
type Story = StoryObj<EntryArgs>

export const Default: Story = {}
/** The name is cut rather than widening the card. */
export const LongName: Story = { args: { name: longName } }
export const Draft: Story = { args: draft }
export const Disabled: Story = { args: { disabled: true } }
export const List: Story = { args: { view: 'list' } }
export const DraftList: Story = { args: { ...draft, view: 'list' } }
