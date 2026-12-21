import type { EditorStore } from '@/app/editor/active-store'

/** One `render` call of one agent. */
interface AgentCall {
  agentId: string
  callId: string
}

/**
 * A step of an agent's streamed `render` call, for the other people in the room. This is the one
 * place an agent's content leaves the app before it is in the document, and it is only the JSX it
 * is about to put there: never a prompt, nor anything from its other tools.
 */
export type AgentPreviewEvent =
  | ({ type: 'start'; pageId: string } & AgentCall)
  | ({ type: 'delta'; text: string } & AgentCall)
  | ({ type: 'finish' } & AgentCall)
  /** Its reply step is over, whether it ended, failed or was stopped, and so are its previews. */
  | { type: 'clear'; agentId: string }

type PreviewSubscriber = (event: AgentPreviewEvent) => void

const subscribers = new WeakMap<EditorStore, Set<PreviewSubscriber>>()

function subscribersOf(store: EditorStore): Set<PreviewSubscriber> {
  const known = subscribers.get(store)
  if (known) return known
  const added = new Set<PreviewSubscriber>()
  subscribers.set(store, added)
  return added
}

export function publishAgentPreview(store: EditorStore, event: AgentPreviewEvent): void {
  subscribers.get(store)?.forEach((receive) => receive(event))
}

/** Hears what this app's agents preview in a document until the returned function is called. */
export function onAgentPreview(store: EditorStore, receive: PreviewSubscriber): () => void {
  const receivers = subscribersOf(store)
  receivers.add(receive)
  return () => receivers.delete(receive)
}
