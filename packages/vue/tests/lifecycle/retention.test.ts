import { afterEach, describe, expect, test } from 'bun:test'

import { TreeNode, treeRenderer } from '#vue-tests/lifecycle/renderer'
import { setStage, strikeStages } from '#vue-tests/shared/input/stage'
import { defineComponent, h, KeepAlive, nextTick, ref, watchEffect } from 'vue'

import { usePropScrub } from '#vue/controls/prop-scrub/use'
import { useUndoBatch } from '#vue/controls/undo-batch/use'
import { provideRetainedActivity } from '#vue/lifecycle/retention/context'
import { createRetainedScopePlugin } from '#vue/lifecycle/retention/plugin'
import { useRetainedPopup } from '#vue/lifecycle/retention/popup'
import { useFontPicker } from '#vue/primitives/FontPicker/useFontPicker'

const unmounts: (() => void)[] = []
afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount()
  strikeStages()
})

/**
 * A panel that can be put away, with one field in it. `setup` is that of the field, and gives
 * what it shows.
 */
function mountPanel(setup: () => () => string) {
  const isShown = ref(true)
  const Field = defineComponent({
    setup() {
      const text = setup()
      return () => h('span', text())
    }
  })
  // The field rests by itself, which only shows if it is not the root of what is kept.
  const Panel = defineComponent({ setup: () => () => h(Field) })
  const app = treeRenderer.createApp({
    setup() {
      provideRetainedActivity(isShown)
      return () => h(KeepAlive, { max: 1 }, { default: () => (isShown.value ? h(Panel) : null) })
    }
  })
  const root = new TreeNode()
  app.use(createRetainedScopePlugin()).mount(root)
  let mounted = true
  const unmount = () => {
    if (mounted) app.unmount()
    mounted = false
  }
  unmounts.push(unmount)
  return {
    root,
    isShown,
    unmount,
    async show(shown: boolean) {
      isShown.value = shown
      await settled()
    }
  }
}

/** One render to put the panel away, one more for its fields to rest. */
async function settled() {
  await nextTick()
  await nextTick()
}

describe('a panel that is put away', () => {
  test('no longer renders nor runs effects, and catches up when it is back', async () => {
    const value = ref(0)
    const count = { setups: 0, renders: 0, effects: 0 }
    const panel = mountPanel(() => {
      count.setups++
      watchEffect(() => {
        void value.value
        count.effects++
      })
      return () => {
        count.renders++
        return `${value.value}`
      }
    })
    await panel.show(false)
    const resting = { ...count }
    value.value = 42
    await settled()
    expect(count).toEqual(resting)

    await panel.show(true)
    expect(panel.root.text).toBe('42')
    expect(count).toMatchObject({ setups: 1, effects: resting.effects + 1 })
    expect(count.renders).toBeGreaterThan(resting.renders)
  })

  test('cancels what is scrubbed in it, and closes its popups for good', async () => {
    const s = setStage({ box: ['RECTANGLE', [10, 0, 50, 50]] })
    const isOpen = ref(false)
    const panel = mountPanel(() => {
      useRetainedPopup(isOpen)
      usePropScrub(s.editor).updateProp([s.layer('box')], 'x', 50)
      return () => (isOpen.value ? 'open' : 'closed')
    })
    isOpen.value = true
    await settled()
    expect([panel.root.text, s.layer('box').x]).toEqual(['open', 50])

    await panel.show(false)
    expect([isOpen.value, s.layer('box').x]).toEqual([false, 10])
    expect(s.editor.isInteractiveEditing()).toBe(false)
    await panel.show(true)
    expect(panel.root.text).toBe('closed')
  })

  test('keeps a change that it already made, as one step to undo', async () => {
    const s = setStage({ box: ['RECTANGLE', [10, 0, 50, 50]] })
    const { editor } = s
    const panel = mountPanel(() => {
      useUndoBatch(editor.undo, editor.beginInteractiveEdit).ensure('x', 'Move')
      editor.updateNodeWithUndo(s.id('box'), { x: 50 })
      return () => ''
    })
    expect(editor.undo.isBatching).toBe(true)
    await panel.show(false)
    expect([editor.undo.isBatching, editor.isInteractiveEditing()]).toEqual([false, false])
    expect(s.layer('box').x).toBe(50)
    editor.undoAction()
    expect([s.layer('box').x, editor.undo.canUndo]).toEqual([10, false])
  })

  test('stays awake if it is back before it rests', async () => {
    const value = ref(0)
    const panel = mountPanel(() => () => `${value.value}`)
    panel.isShown.value = false
    await nextTick()
    await panel.show(true)
    value.value = 1
    await settled()
    expect(panel.root.text).toBe('1')
  })

  test('is not touched again if it is removed before it rests', async () => {
    const value = ref(0)
    let renders = 0
    const panel = mountPanel(() => () => {
      renders++
      return `${value.value}`
    })
    panel.isShown.value = false
    await nextTick()
    panel.unmount()
    await settled()
    const before = renders
    value.value = 1
    await settled()
    expect(renders).toBe(before)
  })
})

test('a font list that comes after its picker was put away or removed is dropped', async () => {
  const answer = () => Promise.withResolvers<string[]>()
  const lists: ReturnType<typeof answer>[] = []
  const pickers: ReturnType<typeof useFontPicker>[] = []
  const panel = mountPanel(() => {
    const picker = useFontPicker({
      modelValue: ref('Inter'),
      listFamilies() {
        const list = answer()
        lists.push(list)
        return list.promise
      }
    })
    useRetainedPopup(picker.open)
    pickers.push(picker)
    return () => ''
  })
  const [picker] = pickers
  const now = () => ({ isLoading: picker.loading.value, families: picker.families.value })
  const openPicker = async () => {
    picker.open.value = true
    await settled()
    expect(now()).toEqual({ isLoading: true, families: [] })
  }

  await openPicker()
  await panel.show(false)
  lists[0].resolve(['Too late'])
  await settled()
  expect(now()).toEqual({ isLoading: false, families: [] })
  expect(picker.open.value).toBe(false)

  await panel.show(true)
  await openPicker()
  expect(lists).toHaveLength(2)
  panel.unmount()
  lists[1].resolve(['Too late'])
  await settled()
  expect(now()).toEqual({ isLoading: false, families: [] })
})
