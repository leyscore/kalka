import { isEqual } from 'es-toolkit/predicate'
import { createContext } from 'reka-ui'
import type { Ref } from 'vue'

import { useCollaborationMessages } from '@kalka/vue'

import type { FollowTarget } from '@/app/presence/types'

/** What people and agents shown together can be asked, by any control among them. */
interface PeopleActions {
  /** Who the view follows now. */
  following: Readonly<Ref<FollowTarget | null>>
  follow: (target: FollowTarget | null) => void
  /** Gives one of your own agents another name, where a list offers it. */
  rename?: (agentId: string, name: string) => void
}

export const [usePeopleActions, providePeopleActions] =
  createContext<PeopleActions>('PeopleActions')

/** A control that follows someone, or stops when it already does. */
export function useFollowToggle() {
  const messages = useCollaborationMessages()
  const { following, follow } = usePeopleActions()
  const isOn = (target: FollowTarget) => isEqual(following.value, target)
  return {
    isOn,
    toggle: (target: FollowTarget) => follow(isOn(target) ? null : target),
    label: (target: FollowTarget, name: string) =>
      isOn(target) ? messages.value.stopFollowing({ name }) : messages.value.follow({ name })
  }
}
