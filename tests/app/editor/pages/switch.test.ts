import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { TimeoutError } from 'es-toolkit/error'

import { createEditor } from '@kalka/core/editor'

import { createPageSwitch } from '@/app/editor/pages/switch'
import {
  createEditorPreparationController,
  type PreparationOutcome
} from '@/app/editor/preparation/controller'
import type { EditorPreparation } from '@/app/editor/preparation/types'
import { toast } from '@/app/shell/ui'

const forgetToasts = () => {
  toast.toasts.value = []
}
beforeEach(forgetToasts)
afterEach(forgetToasts)

/** An editor with two more pages, and a canvas that shows each scene at once unless it is stuck. */
function setup({ canvas = 'working' }: { canvas?: 'working' | 'stuck' } = {}) {
  const editor = createEditor()
  const seen: EditorPreparation[] = []
  const ended: PreparationOutcome[] = []
  const preparations = createEditorPreparationController(
    {
      get preparation() {
        return seen.at(-1) ?? null
      },
      set preparation(preparation) {
        if (!preparation) return
        seen.push(preparation)
        if (canvas === 'working' && preparation.phase === 'preparing-render')
          queueMicrotask(() => preparations.acknowledgePresentation(editor.state.sceneVersion))
      }
    },
    { showTimeoutMs: canvas === 'stuck' ? 1 : 1000, onEnd: (outcome) => ended.push(outcome) }
  )
  const [shop, blog] = ['Shop', 'Blog'].map((name) => editor.graph.addPage(name).id)
  return {
    editor,
    preparations,
    seen,
    ended,
    shop,
    blog,
    switchPage: createPageSwitch(editor, preparations)
  }
}

describe('switching pages', () => {
  test('ends once the canvas shows the page', async () => {
    const { editor, switchPage, seen, ended, shop } = setup()
    await switchPage(shop)
    expect(editor.state.currentPageId).toBe(shop)
    expect(seen[0]).toMatchObject({ kind: 'page-switch', subject: 'Shop' })
    expect(seen.at(-1)).toMatchObject({ phase: 'preparing-render', detail: 'Shop' })
    expect(ended).toMatchObject([{ kind: 'page-switch', outcome: 'completed' }])
  })

  test('one overtaken by another ends quietly, and the last page asked for is shown', async () => {
    const { editor, switchPage, ended, shop, blog } = setup()
    const [overtaken, last] = [switchPage(shop), switchPage(blog)]
    await expect(overtaken).resolves.toBeUndefined()
    await last
    expect(editor.state.currentPageId).toBe(blog)
    expect(ended.map(({ outcome }) => outcome)).toEqual(['cancelled', 'completed'])
  })

  test('says so when the canvas never shows the page', async () => {
    const { switchPage, ended, shop } = setup({ canvas: 'stuck' })
    await expect(switchPage(shop)).rejects.toThrow(TimeoutError)
    expect(ended).toMatchObject([{ outcome: 'failed', failureCode: 'render-failed' }])
    expect(toast.toasts.value).toHaveLength(1)
  })

  test('says that the layout failed when the page cannot be made ready', async () => {
    const { editor, switchPage, ended, shop } = setup()
    editor.preparePage = () => Promise.reject(new Error('No fonts'))
    await expect(switchPage(shop)).rejects.toThrow('No fonts')
    expect(ended).toMatchObject([{ outcome: 'failed', failureCode: 'layout-failed' }])
    expect(toast.toasts.value).toHaveLength(0)
  })

  test('as the end of a longer work, leaves it to that work to say how it went', async () => {
    const { editor, switchPage, preparations, ended, shop } = setup()
    const opening = preparations.begin({ kind: 'document-open', subject: 'shop.fig' })
    await switchPage(shop, { preparation: opening })
    expect(editor.state.currentPageId).toBe(shop)
    expect(ended).toEqual([])
    opening.complete()
    expect(ended).toMatchObject([{ kind: 'document-open', outcome: 'completed' }])
  })
})
