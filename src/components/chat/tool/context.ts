import { inject, provide, type InjectionKey } from 'vue'

type LayersLive = () => boolean
const layersLive: InjectionKey<LayersLive> = Symbol('chat-layers-live')

/**
 * Lets the cards below know whether they can link to layers. They cannot when the conversation
 * belongs to another document.
 */
export function provideLayersLive(live: LayersLive): void {
  provide(layersLive, live)
}

/** On its own, outside a transcript, a tool call is about the open document. */
export function useLayersLive(): LayersLive {
  return inject(layersLive, () => () => true, true)
}
