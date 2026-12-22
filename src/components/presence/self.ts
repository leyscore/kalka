import { computed } from 'vue'

import { useAvatar } from '@/app/collab/avatar'
import { useCollabIdentity } from '@/app/collab/identity'
import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { presenceOf } from '@/app/presence/registry'

import type { PresenceSelf } from './rows'

/** You around the document on screen: your name and color in rooms, and the agents running here. */
export function usePresenceSelf() {
  const identity = useCollabIdentity()
  const avatar = useAvatar()
  // The tab's own store: presence is kept per store, and the editor proxy is not one.
  const store = useActiveEditorStoreRef()
  return computed<PresenceSelf>(() => ({
    name: identity.name.value,
    color: identity.color,
    picture: avatar.url.value,
    agents: store.value ? presenceOf(store.value).agents.value : []
  }))
}
