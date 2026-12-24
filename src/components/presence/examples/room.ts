import { fn } from 'storybook/test'
import { ref } from 'vue'

import type { Color } from '@kalka/scene-graph/primitives'

import { roomPicture } from '@/app/collab/avatar'
import type { FollowTarget } from '@/app/presence/types'

import { providePeopleActions } from '../follow'
import type { PresenceAgentRow, PresencePersonRow } from '../rows'

/** The colors of the people in the presence stories. */
export const colors = {
  dana: { r: 0.3, g: 0.7, b: 0.45, a: 1 },
  ana: { r: 0.92, g: 0.34, b: 0.29, a: 1 },
  ben: { r: 0.2, g: 0.55, b: 0.95, a: 1 },
  cleo: { r: 0.6, g: 0.36, b: 0.86, a: 1 }
} satisfies Record<string, Color>

function agent(
  name: string,
  status: PresenceAgentRow['status'],
  more: Partial<PresenceAgentRow> = {}
): PresenceAgentRow {
  return { id: name.toLowerCase(), name, status, renamable: false, ...more }
}

/** Someone in the room; without a `clientId`, you. */
export function person(
  name: string,
  color: Color,
  more: Partial<PresencePersonRow> = {}
): PresencePersonRow {
  return { name, color, picture: roomPicture({ name, color }), agents: [], ...more }
}

/** You with an agent, Ana with two, and Ben with none. */
export const room = [
  person('Dana', colors.dana, {
    agents: [agent('Fern', 'editing', { page: 'Checkout', renamable: true })]
  }),
  person('Ana', colors.ana, {
    clientId: 2,
    agents: [agent('Orbit', 'thinking', { page: 'Cover' }), agent('Pixel', 'idle')]
  }),
  person('Ben', colors.ben, { clientId: 3 })
]

/** The surface a story shows its component on. */
export function on(surface: string) {
  return () => ({ template: `<div class="${surface}"><story /></div>` })
}

/** What the people in a story are asked. */
export const asked = { follow: fn(), rename: fn() }

/** Shows a story while the view follows someone, or no one. */
export function whileFollowing(target: FollowTarget | null) {
  return () => ({
    setup: () => providePeopleActions({ following: ref(target), ...asked }),
    template: '<story />'
  })
}
