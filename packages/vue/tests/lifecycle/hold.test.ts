import { expect, test } from 'bun:test'

import { defineComponent, h, KeepAlive, nextTick, ref, watchEffect } from 'vue'

import type { FrameScheduler } from '#vue/canvas/frame-request'
import { useUpdatesAfterPaint } from '#vue/lifecycle/hold/after-paint'
import { provideUpdateHold } from '#vue/lifecycle/hold/context'
import type { UpdateHold } from '#vue/lifecycle/hold/context'
import { createHeldScopePlugin } from '#vue/lifecycle/hold/plugin'
import { provideRetainedActivity } from '#vue/lifecycle/retention/context'
import { createRetainedScopePlugin } from '#vue/lifecycle/retention/plugin'

import { createTestRenderer, hostNode } from './renderer'

function expectDefined<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`${name} is missing`)
  return value
}

/** Frame callbacks run by hand, as the display would. */
function manualFrames() {
  const callbacks = new Map<number, () => void>()
  let next = 0
  const display: FrameScheduler = {
    onNextFrame(callback) {
      callbacks.set(++next, callback)
      return next
    },
    cancelFrame: (handle) => void callbacks.delete(handle)
  }
  function frame() {
    const due = [...callbacks.values()]
    callbacks.clear()
    for (const callback of due) callback()
  }
  return { display, frame }
}

const task = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

test('held components neither render nor watch, and catch up once on release', async () => {
  const value = ref(0)
  const shown = ref(true)
  const state: { updates?: UpdateHold } = {}
  let renders = 0,
    effects = 0,
    mounts = 0
  const Leaf = defineComponent({
    setup() {
      mounts++
      watchEffect(() => {
        void value.value
        effects++
      })
      return () => {
        renders++
        return h('span', String(value.value))
      }
    }
  })
  const Branch = defineComponent({ setup: () => () => (shown.value ? h(Leaf) : null) })
  const root = hostNode()
  const app = createTestRenderer()
    .createApp({
      setup() {
        state.updates = provideUpdateHold()
        return () => h(Branch)
      }
    })
    .use(createHeldScopePlugin())
  try {
    app.mount(root)
    const updates = expectDefined(state.updates, 'update hold')
    const before = { renders, effects }
    updates.hold()
    value.value = 1
    value.value = 2
    await nextTick()
    expect({ renders, effects }).toEqual(before)
    expect(updates.isHeld()).toBe(true)
    updates.release()
    await nextTick()
    expect({ renders, effects }).toEqual({
      renders: before.renders + 1,
      effects: before.effects + 1
    })
    expect(root.children[0]?.text).toBe('2')

    // A subtree that changes shape while held mounts and unmounts on release.
    updates.hold()
    shown.value = false
    await nextTick()
    expect(root.children[0]?.text).toBe('2')
    updates.release()
    await nextTick()
    shown.value = true
    await nextTick()
    expect(mounts).toBe(2)
    updates.hold()
    updates.release()
    value.value = 3
    await nextTick()
    expect(root.children[0]?.text).toBe('3')
  } finally {
    app.unmount()
  }
})

test('a release leaves a retained panel that is kept away paused', async () => {
  const active = ref(true),
    value = ref(0)
  const state: { updates?: UpdateHold } = {}
  let renders = 0
  const Field = defineComponent({
    setup: () => () => {
      renders++
      return h('span', String(value.value))
    }
  })
  const Retained = defineComponent({
    setup() {
      provideRetainedActivity(active)
      return () => h(KeepAlive, { max: 1 }, { default: () => (active.value ? h(Field) : null) })
    }
  })
  const app = createTestRenderer()
    .createApp({
      setup() {
        state.updates = provideUpdateHold()
        return () => h(Retained)
      }
    })
    .use(createRetainedScopePlugin())
    .use(createHeldScopePlugin())
  try {
    app.mount(hostNode())
    const updates = expectDefined(state.updates, 'update hold')
    active.value = false
    await nextTick()
    await nextTick()
    const before = renders
    updates.hold()
    value.value = 1
    updates.release()
    await nextTick()
    expect(renders).toBe(before)
    active.value = true
    await nextTick()
    await nextTick()
    expect(renders).toBeGreaterThan(before)
  } finally {
    app.unmount()
  }
})

test('a change updates the subtree after the next frame is painted, or at once when it may not wait', async () => {
  const source = ref(0)
  const waits = ref(true)
  const { display, frame } = manualFrames()
  let renders = 0
  const Leaf = defineComponent({
    setup: () => () => {
      renders++
      return h('span', String(source.value))
    }
  })
  const root = hostNode()
  const app = createTestRenderer()
    .createApp({
      setup() {
        useUpdatesAfterPaint(source, { canHold: () => waits.value, display })
        return () => h(Leaf)
      }
    })
    .use(createHeldScopePlugin())
  try {
    app.mount(root)
    const before = renders
    source.value = 1
    await nextTick()
    expect(renders).toBe(before)
    frame()
    await nextTick()
    expect(renders).toBe(before)
    await task()
    await nextTick()
    expect(renders).toBe(before + 1)
    expect(root.children[0]?.text).toBe('1')

    waits.value = false
    source.value = 2
    await nextTick()
    expect(root.children[0]?.text).toBe('2')
  } finally {
    app.unmount()
  }
})
