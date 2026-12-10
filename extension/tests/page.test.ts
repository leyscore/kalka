import { describe, expect, test } from 'bun:test'

import {
  drivePageCapture,
  PAGE_CAPTURE_GLOBAL,
  readCaptureState,
  type PageCaptureState
} from '../src/page/protocol'

const RESULT = { html: '<div>page</div>', url: 'https://a.test/', layers: 1, images: 0 }

/** A page that answers each poll with the next state, and records what the host evaluated. */
function fakePage(states: PageCaptureState[], picture: string | null = 'data:image/png;base64,AA') {
  const evaluated: string[] = []
  let shots = 0
  return {
    evaluated,
    shots: () => shots,
    host: {
      evaluate: async (expression: string) => {
        evaluated.push(expression)
        if (expression.endsWith('.poll()')) return states.shift() ?? { state: 'working' }
        return undefined
      },
      shoot: async () => {
        shots++
        return picture
      }
    }
  }
}

describe('driving the page capture from a host', () => {
  test('runs the script, starts it, and returns the copy once the page is done', async () => {
    const page = fakePage([{ state: 'working' }, { state: 'done', result: RESULT }])
    const result = await drivePageCapture(page.host, {
      script: 'SCRIPT',
      timeoutMs: 5000,
      pollMs: 1
    })
    expect(result).toEqual(RESULT)
    expect(page.evaluated.slice(0, 2)).toEqual(['SCRIPT', `window.${PAGE_CAPTURE_GLOBAL}.start()`])
  })

  test('takes a picture when the page asks for one and hands it in', async () => {
    const page = fakePage([{ state: 'shot' }, { state: 'done', result: RESULT }])
    await drivePageCapture(page.host, { script: 'SCRIPT', timeoutMs: 5000, pollMs: 1 })
    expect(page.shots()).toBe(1)
    expect(page.evaluated).toContain(
      `window.${PAGE_CAPTURE_GLOBAL}.shot(${JSON.stringify('data:image/png;base64,AA')})`
    )
  })

  test('hands in no picture when the host cannot take one, so the page goes on without', async () => {
    const page = fakePage([{ state: 'shot' }, { state: 'done', result: RESULT }], null)
    await drivePageCapture(page.host, { script: 'SCRIPT', timeoutMs: 5000, pollMs: 1 })
    expect(page.evaluated).toContain(`window.${PAGE_CAPTURE_GLOBAL}.shot(null)`)
  })

  test("fails with the page's reason, and when the page takes too long", async () => {
    const failed = fakePage([{ state: 'failed', message: 'No body.' }])
    await expect(
      drivePageCapture(failed.host, { script: 'SCRIPT', timeoutMs: 5000, pollMs: 1 })
    ).rejects.toThrow('No body.')
    const slow = fakePage([])
    await expect(
      drivePageCapture(slow.host, { script: 'SCRIPT', timeoutMs: 20, pollMs: 5 })
    ).rejects.toThrow('too long')
  })
})

describe("reading the page's answer", () => {
  test('keeps a well-formed copy and nothing else from it', () => {
    expect(readCaptureState({ state: 'done', result: { ...RESULT, extra: 'x' } })).toEqual({
      state: 'done',
      result: RESULT
    })
    expect(readCaptureState({ state: 'shot', extra: 1 })).toEqual({ state: 'shot' })
  })

  test('turns anything a page could send instead into a failure', () => {
    expect(readCaptureState(null).state).toBe('failed')
    expect(readCaptureState('done').state).toBe('failed')
    expect(readCaptureState({ state: 'done', result: { html: 1 } }).state).toBe('failed')
    expect(readCaptureState({ state: 'failed' })).toEqual({
      state: 'failed',
      message: 'The capture failed.'
    })
  })
})
