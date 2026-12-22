import type { Editor } from '@kalka/core/editor'

import { createAndBindVariable } from '#vue/controls/binding-provider/create-variable'
import { useKalkaBindingProvider } from '#vue/controls/binding-provider/kalka'
import { prepareModeEdit } from '#vue/controls/binding-provider/mode-edit'
import { resolveEffectiveBindingValue } from '#vue/controls/binding-provider/resolution'
import type { BindingTarget } from '#vue/controls/binding-provider/types'

/** Makes a number variable of the value and binds the target to it. */
export function createAndBindNumberVariable(
  editor: Editor,
  target: BindingTarget,
  value: number,
  name?: string
): void {
  createAndBindVariable(editor, target, 'FLOAT', value, name)
}

function resolveNumber(editor: Editor, id: string, target?: BindingTarget): number | undefined {
  if (!target) return editor.resolveNumberVariable(id)
  const value = resolveEffectiveBindingValue(editor, id, target)
  return typeof value === 'number' ? value : undefined
}

/** Binds numbers to the document's number variables. */
export function useNumberBindingProvider() {
  return useKalkaBindingProvider<number>({
    type: 'FLOAT',
    resolve: resolveNumber,
    create: createAndBindNumberVariable,
    prepareEdit: (editor, id, target) =>
      prepareModeEdit(editor, id, target, () => resolveNumber(editor, id, target))
  })
}
