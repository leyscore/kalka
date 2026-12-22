import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { UndoManager, type UndoManagerOptions } from '@kalka/scene-graph'

/** A word that steps add letters to, and the history of those steps. */
function word(options?: UndoManagerOptions) {
  const history = new UndoManager(options)
  let written = ''
  const letter = (added: string, coalesceKey?: string) => {
    const from = written
    return {
      label: `type ${added}`,
      coalesceKey,
      forward: () => {
        written = from + added
      },
      inverse: () => {
        written = from
      }
    }
  }
  return {
    history,
    letter,
    read: () => written,
    type: (letters: string) => {
      for (const each of letters) history.apply(letter(each))
    }
  }
}

describe('steps', () => {
  test('nothing was done yet', () => {
    const { history } = word()
    expect([history.canUndo, history.canRedo]).toEqual([false, false])
    expect([history.undoLabel, history.redoLabel]).toEqual([null, null])
    expect([history.undo(), history.redo()]).toEqual([null, null])
  })

  test('undo walks back through them and redo forward again, each saying what it did', () => {
    const { history, read, type } = word()
    type('sky')
    const seen: [string | null, string][] = []
    for (const go of ['undo', 'undo', 'undo', 'redo', 'redo', 'redo'] as const)
      seen.push([history[go](), read()])

    expect(seen).toEqual([
      ['type y', 'sk'],
      ['type k', 's'],
      ['type s', ''],
      ['type s', 's'],
      ['type k', 'sk'],
      ['type y', 'sky']
    ])
    expect([history.undoLabel, history.redoLabel]).toEqual(['type y', null])
  })

  test('one already carried out is only written down', () => {
    const { history, letter, read } = word()
    history.push(letter('a'))
    expect([read(), history.undoLabel]).toEqual(['', 'type a'])
    history.undo()
    history.redo()
    expect(read()).toBe('a')
  })

  test('a new one drops those that were undone', () => {
    const { history, read, type } = word()
    type('ab')
    history.undo()
    expect(history.redoLabel).toBe('type b')
    type('c')
    expect([history.canRedo, history.redo(), read()]).toEqual([false, null, 'ac'])
  })

  test('the oldest are forgotten past the limit', () => {
    const { history, read, type } = word({ limit: 2 })
    type('abcd')
    while (history.canUndo) history.undo()
    expect(read()).toBe('ab')
  })

  test('clearing forgets what was done and undone, and changes nothing', () => {
    const { history, read, type } = word()
    type('ab')
    history.undo()
    history.clear()
    expect([history.canUndo, history.canRedo, read()]).toEqual([false, false, 'a'])
  })
})

describe('batches', () => {
  test('hold many steps in one, replayed in order', () => {
    const { history, read, type } = word()
    type('a')
    history.beginBatch('type a word')
    type('bcd')
    history.commitBatch()

    expect(history.undoLabel).toBe('type a word')
    history.undo()
    expect(read()).toBe('a')
    history.redo()
    expect(read()).toBe('abcd')
  })

  test('one after the other stay apart, as does a step between them', () => {
    const { history, read, type } = word()
    history.runBatch('first', () => type('ab'))
    type('-')
    history.runBatch('second', () => type('cd'))

    const left = []
    while (history.canUndo) left.push([history.undo(), read()])
    expect(left).toEqual([
      ['second', 'ab-'],
      ['type -', 'ab'],
      ['first', '']
    ])
  })

  test('within a batch belong to it', () => {
    const { history, read, type } = word()
    history.runBatch('outer', () => {
      type('a')
      history.runBatch('inner', () => type('bc'))
      type('d')
    })
    expect([history.undo(), read(), history.canUndo]).toEqual(['outer', '', false])
  })

  test('with nothing in them leave no step', () => {
    const { history, type } = word()
    type('a')
    history.beginBatch('nothing')
    history.commitBatch()
    expect(history.undoLabel).toBe('type a')
  })

  test('are taken back when what they run fails', () => {
    const { history, read, type } = word()
    type('a')
    const fail = () =>
      history.runBatch('fails', () => {
        type('bc')
        throw new Error('out of ink')
      })
    expect(fail).toThrow('out of ink')
    expect([read(), history.undoLabel]).toEqual(['a', 'type a'])
  })
})

describe('the editor tells', () => {
  function listen() {
    const { letter } = word()
    const editor = createEditor()
    const told: [undo: string | null, redo: string | null][] = []
    editor.onEditorEvent('history:changed', () => {
      told.push([editor.undo.undoLabel, editor.undo.redoLabel])
    })
    return { editor, history: editor.undo, letter, told }
  }

  test('of every change to its history, which is no change to the document', () => {
    const { editor, history, letter, told } = listen()
    const { sceneVersion } = editor.state
    history.record(letter('a'))
    history.undo()
    history.redo()
    history.clear()
    expect(told).toEqual([
      ['type a', null],
      [null, 'type a'],
      ['type a', null],
      [null, null]
    ])
    expect(editor.state.sceneVersion).toBe(sceneVersion)
  })

  test('of a batch once it is done, and not if it is called off', () => {
    const { history, letter, told } = listen()
    history.beginBatch('called off')
    history.record(letter('a'))
    history.rollbackBatch()

    history.beginBatch('drag', 'slider')
    history.record(letter('b'))
    history.runBatch('within', () => history.record(letter('c')))
    expect(told).toEqual([])
    history.commitBatch()
    // What goes on with the same drag takes the place of its step.
    history.record(letter('d', 'slider'))
    expect(told).toEqual([
      ['drag', null],
      ['type d', null]
    ])
    history.undo()
    expect(history.canUndo).toBe(false)
  })
})
