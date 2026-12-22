import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test'

import type { RenderPlacementInput } from '@kalka/core/design-jsx'

import { MOCK_USAGE, type ModelPart as Part } from '../usage'
import { createStreamGate } from './gate'

export type RenderStreamScenario = ({ jsx: string } | { html: string }) & {
  placement?: RenderPlacementInput
  /** Whether the provider refuses the request at the end instead of asking for the render. */
  outcome?: 'render' | 'provider-error'
  /** What to stop after in the tool's input, in the order it comes. */
  pauseAfter: string[]
}

/** Cuts the tool's input after each marker; the last piece runs the tool, so there must be one. */
function cutAfter(input: string, markers: string[]): string[] {
  let rest = input
  const pieces = markers.map((marker) => {
    const at = marker === '' ? -1 : rest.indexOf(marker)
    if (at < 0) throw new Error(`Stream checkpoint not found: ${marker}`)
    const piece = rest.slice(0, at + marker.length)
    rest = rest.slice(piece.length)
    return piece
  })
  if (rest === '') throw new Error('Nothing is left after the last checkpoint to run the tool')
  return [...pieces, rest]
}

const reply = (parts: Part[]) =>
  convertArrayToReadableStream<Part>([{ type: 'stream-start', warnings: [] }, ...parts])

const finish = (unified: 'stop' | 'tool-calls'): Part => ({
  type: 'finish',
  usage: MOCK_USAGE,
  finishReason: { unified, raw: unified }
})

/** A model that writes a design piece by piece, stopping where asked, and then says "Rendered." */
export function createRenderStreamModel(scenario: RenderStreamScenario) {
  const { placement, outcome = 'render', pauseAfter } = scenario
  const [toolName, source] =
    'html' in scenario ? ['write_html', { html: scenario.html }] : ['render', { jsx: scenario.jsx }]
  const input = JSON.stringify({ ...placement, ...source })
  const id = 'preview-call'

  const written = cutAfter(input, pauseAfter).map((delta): Part => ({
    type: 'tool-input-delta',
    id,
    delta
  }))
  const refused: Part[] = [{ type: 'error', error: new Error('Provider rejected the request') }]
  const called: Part[] = [
    { type: 'tool-input-end', id },
    { type: 'tool-call', toolCallId: id, toolName, input },
    finish('tool-calls')
  ]
  const design: Part[] = [
    { type: 'tool-input-start', id, toolName },
    ...written,
    ...(outcome === 'provider-error' ? refused : called)
  ]
  const answer: Part[] = [
    { type: 'text-start', id: 'done' },
    { type: 'text-delta', id: 'done', delta: 'Rendered.' },
    { type: 'text-end', id: 'done' },
    finish('stop')
  ]

  const gate = createStreamGate<Part>(({ type }) => type === 'tool-input-delta')
  const model = new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      gate.follow(abortSignal)
      const isFirst = model.doStreamCalls.length === 1
      return { stream: isFirst ? reply(design).pipeThrough(gate.transform) : reply(answer) }
    }
  })
  const requestCount = () => model.doStreamCalls.length
  return {
    model,
    requestCount,
    ready: () => requestCount() > 0,
    advance: gate.advance,
    complete: gate.open,
    fail: gate.fail,
    dispose: gate.close
  }
}
