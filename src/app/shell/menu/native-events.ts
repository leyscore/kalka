import { tryOnScopeDispose } from '@vueuse/core'

/** Calls `handler` with the id of each native menu item chosen, until the component goes away. */
export function useNativeMenuEvents(handler: (id: string) => void): void {
  const listening = import('@tauri-apps/api/event').then(({ listen }) =>
    listen<string>('menu-event', ({ payload }) => handler(payload))
  )
  // The component can go before the listener is in place: it is removed as soon as it is.
  tryOnScopeDispose(() => void listening.then((stop) => stop()))
}
