import type { Editor } from '@kalka/core/editor'
import type { Color } from '@kalka/scene-graph/primitives'

import { createAndBindVariable } from '#vue/controls/binding-provider/create-variable'
import { useKalkaBindingProvider } from '#vue/controls/binding-provider/kalka'
import { prepareModeEdit } from '#vue/controls/binding-provider/mode-edit'
import { resolveEffectiveBindingValue } from '#vue/controls/binding-provider/resolution'
import type { BindingTarget } from '#vue/controls/binding-provider/types'

/** Makes a color variable of the value and binds the target to it. */
export function createAndBindColorVariable(
  editor: Editor,
  target: BindingTarget,
  value: Color,
  name?: string
): void {
  createAndBindVariable(editor, target, 'COLOR', value, name)
}

function resolveColor(editor: Editor, id: string, target?: BindingTarget): Color | undefined {
  if (!target) return editor.resolveColorVariable(id)
  const value = resolveEffectiveBindingValue(editor, id, target)
  return value && typeof value === 'object' && 'r' in value ? value : undefined
}

/** Binds colors to the document's color variables. */
export function useColorBindingProvider() {
  return useKalkaBindingProvider<Color>({
    type: 'COLOR',
    resolve: resolveColor,
    create: createAndBindColorVariable,
    prepareEdit: (editor, id, target) =>
      prepareModeEdit(editor, id, target, () => resolveColor(editor, id, target))
  })
}
