import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { createRenderer, ErrorCodes, h, nextTick, onMounted, type Component } from 'vue'

import { isFatalBootErrorInfo, observeBootErrors } from '@/app/shell/support/boot'

const FAILURE = new Error('Broken')
const fail = () => {
  throw FAILURE
}

/** Runs components without showing them. */
const nowhere = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert: () => undefined,
  remove: () => undefined,
  setText: () => undefined,
  setElementText: () => undefined,
  parentNode: () => null,
  nextSibling: () => null,
  patchProp: () => undefined
})

test.each([
  ['setup function', ErrorCodes.SETUP_FUNCTION, true],
  ['render function', ErrorCodes.RENDER_FUNCTION, true],
  ['async component loader', ErrorCodes.ASYNC_COMPONENT_LOADER, true],
  ['scheduler flush', ErrorCodes.SCHEDULER, true],
  ['component update', ErrorCodes.COMPONENT_UPDATE, true],
  ['native event handler', ErrorCodes.NATIVE_EVENT_HANDLER, false],
  ['watcher callback', ErrorCodes.APP_ERROR_HANDLER, false],
  ['mounted hook', 'm', false]
])('an error in a %s leaves the window blank: %p, %p', (place, code, blank) => {
  // Vue names the place in development, and links to it in a production build.
  const link = `https://vuejs.org/error-reference/#runtime-${code}`
  expect([place, link].map(isFatalBootErrorInfo)).toEqual([blank, blank])
})

describe('while the app starts', () => {
  let logged = spyOn(console, 'error')
  beforeEach(() => {
    logged = spyOn(console, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => logged.mockRestore())

  /** Mounts an app being watched, and gives what the watch found. */
  async function start(root: Component, own?: () => void) {
    const app = nowhere.createApp(root)
    app.config.errorHandler = own
    const watch = observeBootErrors(app)
    app.mount({})
    await nextTick()
    const found = watch.stop()
    expect(app.config.errorHandler).toBe(own)
    return found
  }

  test('a component that cannot be set up is found, and still logged', async () => {
    expect(await start({ setup: fail, render: () => h('div') })).toEqual({ error: FAILURE })
    expect(logged).toHaveBeenCalledWith(FAILURE)
  })

  test('one that fails once on screen is only logged', async () => {
    const shown = {
      setup() {
        onMounted(fail)
        return () => h('div')
      }
    }
    expect(await start(shown)).toBeUndefined()
    expect(logged).toHaveBeenCalledWith(FAILURE)
  })

  test("the app's own handler is told as well, in place of the log", async () => {
    const seen: unknown[] = []
    const own = (...told: unknown[]) => void seen.push(...told)
    expect(await start({ render: fail }, own)).toEqual({ error: FAILURE })
    expect(seen[0]).toBe(FAILURE)
    expect(logged).not.toHaveBeenCalledWith(FAILURE)
  })
})
