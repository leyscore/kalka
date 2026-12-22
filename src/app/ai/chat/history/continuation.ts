import type { ChatTransport, UIMessage } from 'ai'

type MessagePart = UIMessage['parts'][number]

/** Whether a model can be sent the part again: anything but a call that never got its answer. */
function isComplete(part: MessagePart): boolean {
  return !('toolCallId' in part) || part.state.startsWith('output-')
}

/** The history a new request sends: partial tool activity stays in history, unpaired calls do not. */
export function requestMessages(messages: UIMessage[]): UIMessage[] {
  return messages.flatMap((message) => {
    const parts = message.parts.filter(isComplete)
    return parts.length > 0 ? { ...message, parts } : []
  })
}

/** `transport`, sending only what a model can be sent of a conversation that was cut off. */
export function resumableTransport(transport: ChatTransport<UIMessage>): ChatTransport<UIMessage> {
  return {
    sendMessages: (request) =>
      transport.sendMessages({ ...request, messages: requestMessages(request.messages) }),
    reconnectToStream: (request) => transport.reconnectToStream(request)
  }
}
