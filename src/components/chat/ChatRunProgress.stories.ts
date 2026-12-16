import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import type { RunProgress } from '@/app/ai/chat/progress/live'

import ChatRunProgress from './ChatRunProgress.vue'

type Args = { progress: RunProgress; floatable?: boolean; floating?: boolean }

const sections = (done: number) =>
  ['Hero', 'Logos', 'Features', 'Pricing', 'Footer'].map((name, index) => ({
    name,
    height: 480,
    done: index < done
  }))

const building: RunProgress = {
  running: true,
  elapsed: 84_000,
  tokens: 12_400,
  sections: sections(2),
  currentSection: 'Features',
  phase: 'build',
  remaining: 126_000,
  limitLeft: null
}

const meta = {
  title: 'App/Chat/Run Progress',
  component: ChatRunProgress,
  tags: ['autodocs'],
  args: { progress: building },
  render: (args) => ({
    components: { ChatRunProgress },
    setup: () => ({ args }),
    template: '<div class="w-80 bg-panel py-2"><ChatRunProgress v-bind="args" /></div>'
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** Two of five sections built: the bar fills and the checklist opens on a click. */
export const BuildingSections: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const toggle = canvas.getByRole('button', { expanded: false })
    await userEvent.click(toggle)
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(canvas.getAllByRole('listitem')).toHaveLength(5)
  }
}

/** An agent that announced no sections, such as one editing a single button. */
export const WithoutSections: Story = {
  args: {
    progress: {
      ...building,
      sections: null,
      currentSection: null,
      phase: 'read',
      remaining: null,
      tokens: null,
      elapsed: 9_000
    }
  }
}

/** The time limit is near: the countdown turns to a warning. */
export const NearTheLimit: Story = {
  args: { progress: { ...building, elapsed: 98_000, limitLeft: 22_000, remaining: 40_000 } }
}

/** The desktop app adds a button that floats the progress over other windows. */
export const OnDesktop: Story = {
  args: { progress: building, floatable: true }
}
