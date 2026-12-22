import type { MockLanguageModelV4 } from 'ai/test'

/** Token usage for mock model responses; tests assert behavior, not accounting. */
export const MOCK_USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined }
}

type Stream = Awaited<ReturnType<MockLanguageModelV4['doStream']>>['stream']

/** What a model streams, piece by piece. */
export type ModelPart = Stream extends ReadableStream<infer Part> ? Part : never
