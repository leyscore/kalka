import type { MenuEntry, usePrototypeMessages } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { openDataFillDialog } from '@/app/editor/sample-data/data'
import { fillSelectionFromBrief, fillSelectionWithExamples } from '@/app/editor/sample-data/fill'
import { aiHidden } from '@/app/settings/preferences/store'

/** Filling the selection with sample content, or with the project's own data and brief. */
export function fillMenu(
  store: EditorStore,
  t: ReturnType<typeof usePrototypeMessages>['value']
): MenuEntry {
  const example = (kind: 'realistic' | 'hard' | 'empty', label: string): MenuEntry => ({
    label,
    testId: `context-fill-${kind}`,
    action: () => fillSelectionWithExamples(store, kind)
  })
  const fromBrief: MenuEntry[] = [
    { separator: true },
    {
      label: t.fillFromBrief,
      testId: 'context-fill-brief',
      action: () => fillSelectionFromBrief(store)
    }
  ]
  return {
    label: t.fillWithExamples,
    testId: 'context-fill-examples',
    sub: [
      example('realistic', t.fillRealistic),
      example('hard', t.fillHard),
      example('empty', t.fillEmpty),
      { separator: true },
      {
        label: t.fillWithData,
        testId: 'context-fill-data',
        action: () => openDataFillDialog(store)
      },
      // The brief is read by the agent.
      ...(aiHidden.value ? [] : fromBrief)
    ]
  }
}
