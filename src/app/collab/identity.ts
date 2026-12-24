import { createGlobalState, useLocalStorage } from '@vueuse/core'
import { computed } from 'vue'

import { randomIndex } from '@kalka/scene-graph/random'

import { generateGuestName } from '@/app/collab/guest-name'
import { PEER_COLORS } from '@/constants'

export const COLLAB_NAME_STORAGE_KEY = 'op-collab-name'

/**
 * Who this person is in every room: one name and one color for the whole app, both kept on this
 * device. Until they choose a name they go by a generated one, such as "Teal Fox", so opening a
 * room never starts with a question.
 */
export const useCollabIdentity = createGlobalState(() => {
  const chosenName = useLocalStorage(COLLAB_NAME_STORAGE_KEY, '')
  const guestName = generateGuestName()
  const colorIndex = useLocalStorage('kalka:collab-color', randomIndex(PEER_COLORS.length))

  return {
    name: computed(() => chosenName.value.trim() || guestName),
    guestName,
    // Fixed at launch: the avatar and everything already drawn in a room use it.
    color: PEER_COLORS[colorIndex.value] ?? PEER_COLORS[0],
    hasChosenName: computed(() => chosenName.value.trim() !== ''),
    setName: (name: string): void => {
      chosenName.value = name.trim()
    }
  }
})
