import type { ChatTransport, UIMessage } from 'ai'

import type { HarnessSessionConfiguration } from '@kalka/harness'

import { stampRunTimes } from '@/app/ai/chat/progress/stats'
import { unlessAborted } from '@/app/runtime/abort'

import { HarnessConversation } from './conversation'
import { spawnHarnessProcess } from './process'

type SendOptions = Parameters<ChatTransport<UIMessage>['sendMessages']>[0]

interface HarnessChat {
  sessionId: string
  configuration: HarnessSessionConfiguration
  /** What the companion's process finds in its environment, such as a key. */
  environment: Record<string, string>
  spawnProcess?: typeof spawnHarnessProcess
}

/** The companion keeps the conversation, so a turn sends only what the person wrote last. */
function lastPrompt(messages: UIMessage[]): string {
  const parts = messages.findLast(({ role }) => role === 'user')?.parts ?? []
  return parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
}

/** Runs a chat through Pi, starting the companion again when a message finds it gone. */
export class HarnessChatTransport implements ChatTransport<UIMessage> {
  private conversation: HarnessConversation | null = null
  /** Pi on its way up. A message stopped meanwhile leaves it to the next one. */
  private starting: Promise<HarnessConversation> | null = null

  constructor(private readonly chat: HarnessChat) {}

  async sendMessages({ messages, abortSignal }: SendOptions) {
    const conversation = await unlessAborted(this.ready(), abortSignal)
    return stampRunTimes(conversation.turn(lastPrompt(messages), abortSignal))
  }

  async reconnectToStream(): Promise<null> {
    return null
  }

  /** Ends the chat so that it can be taken up again. */
  async stop(): Promise<void> {
    await this.leave()?.stop()
  }

  async destroy(): Promise<void> {
    await this.leave()?.destroy()
  }

  private ready(): Promise<HarnessConversation> {
    this.starting ??= this.start().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async start(): Promise<HarnessConversation> {
    const conversation = this.conversation ?? (await this.open())
    await conversation.start(this.chat.configuration)
    return conversation
  }

  private async open(): Promise<HarnessConversation> {
    const { sessionId, environment, spawnProcess = spawnHarnessProcess } = this.chat
    const companion = await spawnProcess({ environment })
    const conversation = new HarnessConversation(companion, sessionId, () => {
      if (this.conversation === conversation) this.conversation = null
    })
    this.conversation = conversation
    return conversation
  }

  private leave(): HarnessConversation | null {
    const { conversation } = this
    this.conversation = null
    return conversation
  }
}
