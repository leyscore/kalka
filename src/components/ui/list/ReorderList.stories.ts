import type { Meta, StoryObj } from '@storybook/vue3-vite'

import MovedRows from './examples/MovedRows.vue'

const meta = {
  title: 'Design System/Lists/Reorder List',
  component: MovedRows
} satisfies Meta<typeof MovedRows>

export default meta
export const Default: StoryObj<typeof meta> = {}
