import { onScopeDispose } from 'vue'

type Unsubscribe = () => void

/**
 * Keeps subscriptions to the desktop app for as long as the calling component lives. They are
 * made over the bridge, so the component can be gone before one is there: it is then dropped as
 * it arrives. The function returned can be called at any time, such as after other work.
 */
export function useSubscriptions() {
  const active: Unsubscribe[] = []
  let disposed = false
  onScopeDispose(() => {
    disposed = true
    for (const unsubscribe of active.splice(0)) unsubscribe()
  })

  return async (subscribe: () => Promise<Unsubscribe>): Promise<void> => {
    const unsubscribe = await subscribe()
    if (disposed) unsubscribe()
    else active.push(unsubscribe)
  }
}
