import type { RenderPlacementInput } from '@kalka/core/design-jsx'

import { calls, finished, says, scriptedModel, type ModelPart } from './scripted-model'

export type HeldScenario = ({ jsx: string } | { html: string }) & {
  placement?: RenderPlacementInput
  /** Where the drawing is held, in order: after each of these pieces of its call's input. */
  holdAfter: string[]
  /** The provider gives up on the call instead of finishing it. */
  refused?: boolean
}

/** `input` cut after each of `marks`, which it holds in that order, with something after them. */
function cut(input: string, marks: readonly string[]): string[] {
  const pieces: string[] = []
  let rest = input
  for (const mark of marks) {
    const end = rest.indexOf(mark) + mark.length
    if (end < mark.length || end === rest.length) throw new Error(`Cannot hold after ${mark}`)
    pieces.push(rest.slice(0, end))
    rest = rest.slice(end)
  }
  return [...pieces, rest]
}

/** Keeps a stream waiting until a test lets it go on. */
class Hold {
  #passes = 0
  #end: 'open' | 'cut' | 'left' | null = null
  #changed = Promise.withResolvers<null>()

  /** Waits for a pass. Resolves to false when nobody listens any more. */
  async pass(): Promise<boolean> {
    while (this.#passes === 0 && !this.#end) await this.#changed.promise
    if (this.#end === 'cut') throw new Error('Provider disconnected')
    this.#passes--
    return this.#end !== 'left'
  }

  allow(): void {
    this.#passes++
    this.#wake()
  }

  end(how: 'open' | 'cut' | 'left'): void {
    this.#end ??= how
    this.#wake()
  }

  #wake(): void {
    this.#changed.resolve(null)
    this.#changed = Promise.withResolvers()
  }
}

/** A stream of what `parts` yields, which fails when it throws. */
function streamOf(parts: AsyncGenerator<ModelPart, void>): ReadableStream<ModelPart> {
  return new ReadableStream({
    async pull(stream) {
      const next = await parts.next()
      if (next.done) stream.close()
      else stream.enqueue(next.value)
    }
  })
}

/**
 * A model that draws `scenario` with one call, whose input it streams as far as a test lets it,
 * and says "Rendered." once the tool ran.
 */
export function heldModel({ placement, holdAfter, refused, ...source }: HeldScenario) {
  const toolName = 'html' in source ? 'write_html' : 'render'
  const input = { ...placement, ...source }
  const pieces = cut(JSON.stringify(input), holdAfter)
  const id = 'drawing'
  const hold = new Hold()

  async function* draw(): AsyncGenerator<ModelPart, void> {
    yield { type: 'stream-start', warnings: [] }
    yield { type: 'tool-input-start', id, toolName }
    for (const delta of pieces) {
      if (!(await hold.pass())) return
      yield { type: 'tool-input-delta', id, delta }
    }
    if (refused) {
      yield { type: 'error', error: new Error('Provider rejected the request') }
      return
    }
    yield { type: 'tool-input-end', id }
    yield calls(id, toolName, input)
    yield finished('tool-calls')
  }

  const model = scriptedModel((nth, { abortSignal }) => {
    if (nth > 0) return says('Rendered.')
    abortSignal?.addEventListener('abort', () => hold.end('left'), { once: true })
    return streamOf(draw())
  })
  return {
    model,
    /** How often the model was asked. */
    requests: () => model.doStreamCalls.length,
    next: () => hold.allow(),
    finish: () => hold.end('open'),
    disconnect: () => hold.end('cut'),
    leave: () => hold.end('left')
  }
}
