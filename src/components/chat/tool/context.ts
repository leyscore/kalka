import { inject, provide, type InjectionKey } from 'vue'

type LayersLive = () => boolean
const layersLive: InjectionKey<LayersLive> = Symbol('chat-layers-live')

/**
 * Says whether layer IDs in the transcript refer to the open document. A conversation from another
 * document shows its tool calls, but their layers are not this document's.
 */
export function provideLayersLive(live: LayersLive): void {
  provide(layersLive, live)
}

/** On its own, outside a transcript, a tool call is about the open document. */
export function useLayersLive(): LayersLive {
  return inject(layersLive, () => () => true, true)
}
