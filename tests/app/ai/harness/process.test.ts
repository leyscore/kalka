import { afterEach, expect, test } from 'bun:test'

import { spawnHarnessProcess } from '@/app/ai/harness/process'

import { fakeDesktop, pretendNavigator, WINDOWS } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

async function startCompanion(environment: Record<string, string>) {
  const desktop = await fakeDesktop({
    'plugin:shell|spawn': 45,
    'plugin:shell|stdin_write': null,
    'plugin:shell|kill': null
  })
  const companion = await spawnHarnessProcess({ environment })
  return { desktop, companion }
}

test('the companion gets keys in its environment, never in a message', async () => {
  const { desktop, companion } = await startCompanion({ KALKA_HARNESS_API_KEY: 'secret' })
  await companion.send({ id: 'one', method: 'service.shutdown' })

  expect(desktop.calls[0]).toMatchObject({
    command: 'plugin:shell|spawn',
    args: {
      program: 'kalka-harness',
      args: [],
      options: { encoding: 'raw', env: { KALKA_HARNESS_API_KEY: 'secret' } }
    }
  })
  const { buffer } = desktop.calls[1].args as { buffer: number[] }
  const message = new TextDecoder().decode(Uint8Array.from(buffer))
  expect(JSON.parse(message)).toMatchObject({ id: 'one', method: 'service.shutdown' })
  expect(message).not.toContain('secret')
})

test('an answer of the companion is read whole, however it is cut up', async () => {
  const { desktop, companion } = await startCompanion({})
  const answer = { type: 'response', id: 'one', result: { ok: true } }
  const bytes = [...new TextEncoder().encode(`\n${JSON.stringify(answer)}\n`)]
  desktop.send({ event: 'Stdout', payload: bytes.slice(0, 12) })
  desktop.send({ event: 'Stdout', payload: bytes.slice(12) })

  expect((await companion.messages.getReader().read()).value).toEqual<unknown>(answer)
})

test('what the companion says ends when it stops, after its last answer', async () => {
  const { desktop, companion } = await startCompanion({})
  const last = JSON.stringify({ type: 'response', id: 'last' })
  desktop.send({ event: 'Stdout', payload: [...new TextEncoder().encode(`${last}\n`)] })
  desktop.send({ event: 'Terminated', payload: { code: 1, signal: null } })

  const said = await Array.fromAsync(companion.messages)
  expect(said.map(({ id }) => id)).toEqual(['last'])
})

test('the companion is started through cmd on Windows, where it is a script', async () => {
  const browser = pretendNavigator({ userAgent: WINDOWS })
  try {
    const { desktop } = await startCompanion({})
    expect(desktop.calls[0].args).toMatchObject({
      program: 'cmd-kalka-harness',
      args: ['/c', 'kalka-harness'],
      options: { env: {} }
    })
  } finally {
    browser.restore()
  }
})
