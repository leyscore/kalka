import type {
  BindingProvider,
  BindingTarget,
  BindingValueEdit
} from '#vue/controls/binding-provider/types'

/**
 * Starts an edit of every variable the targets are bound to, one for each value that is stored.
 * Nothing when one of them cannot be edited, since the others would then drift from it.
 */
export function prepareBindingEdits<V>(
  provider: BindingProvider<V>,
  targets: readonly BindingTarget[]
): BindingValueEdit<V>[] | undefined {
  const edits = new Map<string, BindingValueEdit<V>>()
  for (const { nodeId, path } of targets) {
    const target = { nodeId, path }
    const variable = provider.getBound(target)
    const edit = variable && provider.prepareEdit?.(variable.id, target)
    if (!edit) return undefined
    edits.set(edit.key, edit)
  }
  return [...edits.values()]
}
