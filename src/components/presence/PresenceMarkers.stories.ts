import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect } from 'storybook/test'

import type { Figure } from '@/app/presence/room'

import { colors } from './examples/room'
import PresenceMarkers from './PresenceMarkers.vue'

interface Args {
  entries: Figure[]
}

function entry(kind: Figure['kind'], name: string, owner: keyof typeof colors): Figure {
  return { kind, name, color: colors[owner], id: `${kind}:${name}` }
}

const ana = entry('person', 'Ana', 'ana')
const orbit = entry('agent', 'Orbit', 'ana')
const ben = entry('person', 'Ben', 'ben')
const fern = entry('agent', 'Fern', 'dana')

const meta: Meta<Args> = {
  title: 'App/Collaboration/Page Presence Markers',
  tags: ['autodocs'],
  component: PresenceMarkers,
  decorators: [
    () => ({
      template: `
        <div class="flex w-56 items-center gap-2 bg-panel p-3 text-xs text-surface">
          <span class="flex-1">Checkout</span>
          <story />
        </div>`
    })
  ]
}
export default meta

export const Person: StoryObj<Args> = { args: { entries: [ben] } }
export const YourAgent: StoryObj<Args> = { args: { entries: [fern] } }

export const PersonAndTheirAgent: StoryObj<Args> = {
  args: { entries: [ana, orbit] },
  async play({ canvas }) {
    await expect(canvas.getByRole('img')).toHaveAccessibleName('Ana, Orbit')
  }
}

export const MoreThanFit: StoryObj<Args> = {
  args: { entries: [ana, orbit, ben, entry('agent', 'Pixel', 'ben'), fern] },
  async play({ canvas }) {
    await expect(canvas.getByRole('img')).toHaveAccessibleName('Ana, Orbit, Ben, Pixel, Fern')
    await expect(canvas.getByText('+2')).toBeVisible()
  }
}

export const Nobody: StoryObj<Args> = {
  args: { entries: [] },
  async play({ canvas }) {
    await expect(canvas.queryByRole('img')).toBeNull()
  }
}
