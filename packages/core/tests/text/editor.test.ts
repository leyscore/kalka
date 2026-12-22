import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { textLayer } from '#core-tests/helpers/text'
import type { Paragraph } from 'canvaskit-wasm'

import type { SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas'
import { TextEditor } from '#core/text/editor'

/**
 * A renderer whose text is 20 high with a character every 10 across, and which counts the
 * paragraphs it built and the ones deleted.
 */
function gridRenderer() {
  const log = { built: [] as string[], deleted: 0, hitY: Number.NaN }
  const renderer = {
    fontGeneration: 1,
    buildParagraph: ({ text }: SceneNode) => {
      log.built.push(text)
      return {
        getHeight: () => 20,
        getGlyphPositionAtCoordinate: (x: number, y: number) => {
          log.hitY = y
          return { pos: Math.min(text.length, Math.max(0, Math.round(x / 10))) }
        },
        delete: () => void log.deleted++
      } as Partial<Paragraph>
    }
  }
  return { log, renderer }
}

function editing(text: string, props: Partial<SceneNode> = {}) {
  const node = textLayer(text, props)
  const { log, renderer } = gridRenderer()
  const editor = new TextEditor()
  editor.setRenderer(renderer as Partial<SkiaRenderer> as SkiaRenderer)
  editor.start(node)
  const state = () => {
    const { text, cursor, selectionAnchor } = expectDefined(editor.state, 'edit')
    return { text, cursor, selectionAnchor }
  }
  return { editor, node, log, renderer, state }
}

describe('an edit with no editor of the host', () => {
  test('starts at the end of the text and lasts until it stops', () => {
    const { editor, node, log, state } = editing('Hello')
    expect(editor.isActive).toBe(true)
    expect(editor.state?.nodeId).toBe(node.id)
    expect(state()).toEqual({ text: 'Hello', cursor: 5, selectionAnchor: null })

    editor.stop()
    editor.stop()
    expect(editor.isActive).toBe(false)
    expect(editor.state).toBeNull()
    expect(log).toMatchObject({ built: ['Hello'], deleted: 1 })
  })

  test('types at the cursor, or over the selection', () => {
    const { editor, node, state } = editing('Hello')
    editor.setCursorAt(20, 0)
    editor.insert('y', node)
    expect(state()).toEqual({ text: 'Heyllo', cursor: 3, selectionAnchor: null })

    editor.setCursorAt(60, 0, true)
    editor.insert('!', node)
    expect(state()).toEqual({ text: 'Hey!', cursor: 4, selectionAnchor: null })

    editor.selectAll()
    editor.insert('Bye', node)
    expect(state()).toEqual({ text: 'Bye', cursor: 3, selectionAnchor: null })
  })

  test('deletes the character before the cursor, or the selection', () => {
    const { editor, node, state } = editing('Hello')
    editor.backspace(node)
    expect(state()).toEqual({ text: 'Hell', cursor: 4, selectionAnchor: null })

    editor.setCursorAt(30, 0)
    editor.setCursorAt(10, 0, true)
    editor.backspace(node)
    expect(state()).toEqual({ text: 'Hl', cursor: 1, selectionAnchor: null })

    editor.setCursorAt(0, 0)
    editor.backspace(node)
    expect(state()).toEqual({ text: 'Hl', cursor: 0, selectionAnchor: null })
  })

  test('drags the selection from where it began, either way', () => {
    const { editor, state } = editing('Hello')
    editor.setCursorAt(20, 0)
    editor.setCursorAt(40, 0, true)
    expect(state()).toMatchObject({ cursor: 4, selectionAnchor: 2 })
    editor.setCursorAt(0, 0, true)
    expect(state()).toMatchObject({ cursor: 0, selectionAnchor: 2 })
  })

  test('selects the word at a point, up to spaces and punctuation', () => {
    const { editor, state } = editing('one (two) three')
    const wordAt = (index: number) => {
      editor.selectWordAt(index * 10, 0)
      const { cursor, selectionAnchor } = state()
      return [selectionAnchor, cursor]
    }
    expect(wordAt(1)).toEqual([0, 3])
    expect(wordAt(6)).toEqual([5, 8])
    expect(wordAt(12)).toEqual([10, 15])
  })

  test('finds characters where the vertical alignment draws them', () => {
    for (const [textAlignVertical, top] of [
      ['TOP', 0],
      ['CENTER', 40],
      ['BOTTOM', 80]
    ] as const) {
      const { editor, log } = editing('Hello', { height: 100, textAlignVertical })
      editor.setCursorAt(0, top + 3)
      expect(log.hitY).toBe(3)
    }
    const { editor, log } = editing('Hello', { height: 10, textAlignVertical: 'BOTTOM' })
    editor.setCursorAt(0, 3)
    expect(log.hitY).toBe(3)
  })

  test('lays the text out again once a font arrived', () => {
    const { editor, renderer, log } = editing('Hello')
    const { paragraph } = expectDefined(editor.state, 'edit')
    expect(editor.state?.paragraph).toBe(paragraph)
    renderer.fontGeneration++
    expect(editor.state?.paragraph).not.toBe(paragraph)
    expect(log).toMatchObject({ built: ['Hello', 'Hello'], deleted: 1 })
  })

  test('edits without a renderer, but cannot tell characters at a point', () => {
    const editor = new TextEditor()
    const node = textLayer('Hi')
    editor.start(node)
    editor.setCursorAt(0, 0)
    editor.selectWordAt(0, 0)
    editor.insert('!', node)
    expect(editor.state).toMatchObject({ text: 'Hi!', cursor: 3, paragraph: null })
  })

  test('ignores input while nothing is edited', () => {
    const editor = new TextEditor()
    const node = textLayer('Hi')
    editor.insert('!', node)
    editor.backspace(node)
    editor.selectAll()
    expect(editor.state).toBeNull()
  })
})
