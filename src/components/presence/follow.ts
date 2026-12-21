import { isEqual } from 'es-toolkit/predicate'

import { useCollaborationMessages } from '@kalka/vue'

import type { FollowTarget } from '@/app/presence/types'

/**
 * What a control that follows someone needs: whether it is on, what a click asks for, and what
 * the control is called. `following` reads who is followed now.
 */
export function useFollowToggle(following: () => FollowTarget | null) {
  const messages = useCollaborationMessages()
  const isOn = (target: FollowTarget) => isEqual(following(), target)
  return {
    isOn,
    /** The target to follow after a click, or null when the click stops following it. */
    toggled: (target: FollowTarget) => (isOn(target) ? null : target),
    label: (target: FollowTarget, name: string) =>
      isOn(target) ? messages.value.stopFollowing({ name }) : messages.value.follow({ name })
  }
}
