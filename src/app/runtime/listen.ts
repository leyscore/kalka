import { onScopeDispose } from 'vue'

type Unlisten = () => void

/**
 * Listens to the desktop app for as long as the calling component lives. Its events are
 * subscribed to over the bridge, so the component can be gone before the subscription is there:
 * it is then dropped as it arrives.
 */
export function useListening(subscribe: () => Promise<Unlisten>): Promise<void> {
  let disposed = false
  let unlisten: Unlisten | undefined
  onScopeDispose(() => {
    disposed = true
    unlisten?.()
  })
  return subscribe().then((stop) => {
    if (disposed) stop()
    else unlisten = stop
    return undefined
  })
}
