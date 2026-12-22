import type { Meta, StoryObj } from '@storybook/vue3-vite'

import UsageChart from './UsageChart.vue'

const TOKENS = [40, 90, 0, 0, 120, 195, 70, 30, 88, 2, 0, 140, 160, 55]

interface UsageChartProps {
  days: readonly { day: string; tokens: number }[]
}

const meta = {
  title: 'App/Settings/Usage Chart',
  component: UsageChart,
  args: {
    days: TOKENS.map((thousands, index) => ({
      day: `2026-12-${String(index + 9).padStart(2, '0')}`,
      tokens: thousands * 1000
    }))
  },
  render: (args) => ({
    components: { UsageChart },
    setup: () => ({ args }),
    template: '<div class="w-140 bg-panel"><UsageChart v-bind="args" /></div>'
  })
} satisfies Meta<UsageChartProps>

export default meta
type Story = StoryObj<typeof meta>

/** Busy days, quiet ones, and days without any. */
export const Days: Story = {}

/** Nothing used yet: an empty chart, not a broken one. */
export const Empty: Story = {
  args: { days: meta.args.days.map(({ day }) => ({ day, tokens: 0 })) }
}
