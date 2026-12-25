import { generateText, type FilePart, type TextPart } from 'ai'
import { fromUint8Array } from 'js-base64'

import { ACP_AGENTS, HARNESS_PROVIDER_ID } from '@kalka/core/constants'

import { reasoningCallSettings } from '@/app/ai/chat/reasoning'
import { isConfigured } from '@/app/ai/chat/storage'
import {
  createAIModelRuntime,
  resolveAIModelRole,
  type AIModelRole,
  type DirectAIModelRuntime
} from '@/app/ai/models'
import { countUsage } from '@/app/usage'

/**
 * One question to the model or the coding agent the person connected, outside any conversation:
 * the prompt of an image, the pages of a new project. It has no tools and changes nothing.
 */
export interface WriterQuestion {
  text: string
  /** The longest answer to pay for. */
  maxTokens: number
  /** A PNG to look at, made only for a model that sees. */
  picture?: () => Promise<Uint8Array | null>
}

/** Who answers: a model that sees the design before one that only reads its words. */
function writerRole(): AIModelRole | null {
  if (resolveAIModelRole('vision')) return 'vision'
  const design = isConfigured.value ? resolveAIModelRole('design') : null
  return design && design.connection.providerID !== HARNESS_PROVIDER_ID ? 'design' : null
}

/** Whether a model or an agent the person connected can answer. */
export const canAskWriter = (): boolean => writerRole() !== null

async function askModel(
  { model, role }: DirectAIModelRuntime,
  question: string,
  picture: Uint8Array | null,
  maxTokens: number,
  abortSignal: AbortSignal
): Promise<string> {
  const { profile, connection } = role
  const content: Array<TextPart | FilePart> = [{ type: 'text', text: question }]
  if (picture) content.push({ type: 'file', mediaType: 'image/png', data: picture })
  const { text, usage } = await generateText({
    model,
    abortSignal,
    maxOutputTokens: Math.min(profile.maxOutputTokens, maxTokens),
    ...reasoningCallSettings(connection.providerID, profile.thinkingLevel),
    messages: [{ role: 'user', content }]
  })
  countUsage({
    provider: connection.providerID,
    model: profile.customModelID || profile.modelID,
    conversation: null,
    replies: 1,
    input: usage.inputTokens ?? 0,
    output: usage.outputTokens ?? 0
  })
  return text
}

async function askCodingAgent(
  providerID: string,
  question: string,
  picture: Uint8Array | null,
  signal: AbortSignal
): Promise<string> {
  const agentDef = ACP_AGENTS.find(({ id }) => `acp:${id}` === providerID)
  if (!agentDef) throw new Error(`Unknown agent: ${providerID}`)
  const [{ askAgent }, { homeDir }] = await Promise.all([
    import('@/app/ai/acp/ask'),
    import('@tauri-apps/api/path')
  ])
  const answer = await askAgent(
    agentDef,
    await homeDir(),
    [
      { type: 'text', text: question },
      ...(picture
        ? [{ type: 'image' as const, mimeType: 'image/png', data: fromUint8Array(picture) }]
        : [])
    ],
    signal
  )
  countUsage({ provider: providerID, model: agentDef.name, conversation: null, replies: 1 })
  return answer
}

/** The words of the answer, as the model wrote them. */
export async function askWriter(
  { text, maxTokens, picture }: WriterQuestion,
  signal: AbortSignal
): Promise<string> {
  const role = writerRole()
  const runtime = role && (await createAIModelRuntime(role))
  if (!runtime) throw new Error('No model is connected')
  const sees = role === 'vision' || runtime.kind === 'acp'
  const seen = sees && picture ? await picture() : null
  return runtime.kind === 'direct'
    ? askModel(runtime, text, seen, maxTokens, signal)
    : askCodingAgent(runtime.role.connection.providerID, text, seen, signal)
}
