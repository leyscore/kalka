import type { SampleScenario } from '@kalka/core/editor'
import { randomInt } from '@kalka/scene-graph/random'
import { commandMessages, locale, prototypeMessages } from '@kalka/vue'

import { queueChatPrompt } from '@/app/ai/chat/queued-prompt'
import type { EditorStore } from '@/app/editor/active-store'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { toast } from '@/app/shell/ui'

/**
 * "Fill with examples" from the canvas menu: the selected list, card or screen gets believable
 * content at once, in one undo step the notification can take back. Each fill draws new
 * examples.
 */
export function fillSelectionWithExamples(store: EditorStore, scenario: SampleScenario): void {
  const ids = [...store.state.selectedIds]
  const m = prototypeMessages.get()
  const changed = store.fillWithExamples(ids, { scenario, seed: randomInt(), locale: locale.get() })
  if (changed === 0) {
    toast.info(m.fillNothing)
    return
  }
  toast.info(m.filledWithExamples({ count: String(changed) }), {
    label: commandMessages.get().undo,
    run: () => store.undoAction()
  })
}

/** The same, written by the agent, which reads the project's brief to fit the content to it. */
export function fillSelectionFromBrief(store: EditorStore): void {
  const nodes = [...store.state.selectedIds]
    .map((id) => store.graph.getNode(id))
    .filter((node) => node !== undefined)
    .map((node) => ({ id: node.id, name: node.name, type: node.type }))
  if (nodes.length === 0) return
  const m = prototypeMessages.get()
  queueChatPrompt(
    store,
    'Fill the selected layers with realistic example content that fits this project’s brief ' +
      'and audience: names, prices, reviews, dates and long texts as real users would write ' +
      'them. Only replace placeholder or sample text; keep the layout, styles, button labels ' +
      'and navigation as they are.',
    { displayText: m.fillFromBrief, nodes }
  )
  useLeftPanel().show('ai')
}
