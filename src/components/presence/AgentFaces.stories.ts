import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AgentFaces from './AgentFaces.vue'
import type { AgentFace, AgentFaceState } from './faces'

interface AgentFacesProps {
  faces: readonly AgentFace[]
  open?: string | null
}

const face = (name: string, color: string, state: AgentFaceState): AgentFace => ({
  name,
  color,
  state,
  conversation: { agent: name }
})
const pebble = face('Pebble', 'rgb(217 119 87)', 'ready')

/** A document's agents as their creatures, over the full-screen canvas. */
const meta = {
  title: 'App/Presence/AgentFaces',
  component: AgentFaces,
  args: { faces: [pebble] },
  render: (args) => ({
    components: { AgentFaces },
    setup: () => ({ args }),
    template:
      '<div class="inline-flex h-12 rounded-xl border border-border bg-panel"><AgentFaces v-bind="args" /></div>'
  })
} satisfies Meta<AgentFacesProps>

export default meta
type Story = StoryObj<AgentFacesProps>

export const Alone: Story = {}

/** One draws, one waits on an answer and is named, one has screens to review. */
export const SeveralAgents: Story = {
  args: {
    faces: [
      { ...pebble, state: 'working' },
      face('Fern', 'rgb(61 159 107)', 'waiting'),
      face('Orbit', 'rgb(124 92 222)', 'review')
    ],
    open: 'Fern'
  }
}
