import type { MockLanguageModelV4 } from 'ai/test'

import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'

import { heldModel, type HeldScenario } from '../held-model'
import { calls, says, scriptedModel } from '../scripted-model'
import { answerWith, openEditor } from './bridge'

/** The app's own tool loop over `model`: tools run and edit the document as in the real app. */
function runTools(model: MockLanguageModelV4): void {
  const store = openEditor()
  answerWith(() =>
    createToolLoopTransport({
      store,
      model,
      providerID: 'openai',
      effectiveModelID: 'scripted',
      maxOutputTokens: 4096,
      thinkingLevel: () => 'default'
    })
  )
}

/**
 * Every request adds a frame named `Card`, then is answered "Done". What the model read last is
 * kept on the page's root element, as `data-last-model-request`.
 */
export function drawCards(): void {
  const model = scriptedModel((nth, { prompt }) => {
    if (prompt.at(-1)?.role === 'tool') return says('Done')
    const request = prompt.findLast(({ role }) => role === 'user')
    const parts = Array.isArray(request?.content) ? request.content : []
    const text = parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
    document.documentElement.dataset.lastModelRequest = text
    return [calls(`call-${nth}`, 'render', { jsx: '<Frame name="Card" w={120} h={80} />' })]
  })
  runTools(model)
}

/** A screen of a small shop's site. */
function screen(name: string, accent: string): string {
  const page = `width:1200px;height:760px;padding:64px;background:#fbf7f1;font-family:Inter;display:flex;flex-direction:column;gap:24px`
  return `<div id="${name}" aria-label="${name}" style="${page}">
    <h1 style="font-size:64px;margin:0">${name}</h1>
    <p style="font-size:22px;margin:0">Roasted every morning.</p>
    <div style="width:220px;height:56px;border-radius:28px;background:${accent}"></div>
  </div>`
}

/** An agent that asks two questions, recommends an answer to each, then writes two screens. */
export function interview(): void {
  const ask = (question: string, options: string[], recommended: string) => ({
    question,
    options,
    recommended
  })
  const questions = [
    ask('What is the business?', ['A coffee roaster', 'A bakery', 'A café'], 'A coffee roaster'),
    ask(
      'Which colours?',
      ['Logo colours', 'Black and white', 'Warm cream and brown'],
      'Warm cream and brown'
    )
  ]
  const steps = [
    [calls('ask', 'ask_user', { questions })],
    [
      calls('say', 'set_status', { text: 'Composing the home page' }),
      calls('home', 'write_html', { html: screen('Home', '#c2410c'), x: 0, y: 0 }),
      calls('pricing', 'write_html', { html: screen('Pricing', '#1d4ed8'), x: 1320, y: 0 })
    ],
    says('Done.')
  ]
  runTools(scriptedModel((nth) => steps[nth]))
}

/** The agent draws `scenario` as far as a test lets it, and says "Rendered." once it is there. */
export function holdDrawing(scenario: HeldScenario) {
  const { model, ...hold } = heldModel(scenario)
  runTools(model)
  return hold
}
