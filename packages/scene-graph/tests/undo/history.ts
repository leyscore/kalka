import { UndoManager } from '@kalka/scene-graph'

/** A history whose steps only write down when they are undone and redone. */
export function writtenHistory(options?: ConstructorParameters<typeof UndoManager>[0]) {
  const undo = new UndoManager(options)
  const written: string[] = []
  const step = (label: string) => ({
    label,
    forward: () => written.push(`redo ${label}`),
    inverse: () => written.push(`undo ${label}`)
  })
  /** Has an open batch end when the history is about to be used, as an idle picker's does. */
  const settle = (then: () => void = () => undefined) =>
    undo.onBeforeHistory(() => {
      if (!undo.isBatching) return
      undo.commitBatch()
      then()
    })
  const push = (...labels: string[]) => {
    const steps = labels.map(step)
    for (const each of steps) undo.push(each)
    return steps
  }
  return { undo, written, step, push, settle }
}
