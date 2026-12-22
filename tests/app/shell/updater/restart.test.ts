import { afterEach, expect, test } from 'bun:test'

import {
  requestRestartApproval,
  RESTART_REPLY_EVENT,
  RESTART_REQUEST_EVENT
} from '@/app/shell/updater/restart'

import { clearTauriMocks, installTauriMockWindow } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

/** What a window does when asked to close its documents; one that is `gone` closed just before. */
type Answer = 'agrees' | 'refuses' | 'closes' | 'gone'
type Invoke = (command: string, args?: unknown) => Promise<unknown>
interface EventSentTo {
  target: { label: string }
  event: string
  payload: { id: string }
}

/** The Software Update window beside editor windows, and the events it sends them. */
async function besideEditors(editors: Record<string, Answer>) {
  installTauriMockWindow()
  const { mockIPC } = await import('@tauri-apps/api/mocks')
  const { emit, TauriEvent } = await import('@tauri-apps/api/event')
  let listed = false
  mockIPC(
    (command) => {
      if (command !== 'plugin:window|get_all_windows') return null
      // The first look lists them all; a window that is gone is missing from then on.
      const open = Object.keys(editors).filter((label) => !listed || editors[label] !== 'gone')
      listed = true
      return [...open, 'updater']
    },
    { shouldMockEvents: true }
  )

  const sent: string[] = []
  const { __TAURI_INTERNALS__: bridge } = window as typeof window & {
    __TAURI_INTERNALS__: { invoke: Invoke }
  }
  const { invoke } = bridge
  // Tauri's own mock drops the events sent to one window, so the editors answer here.
  bridge.invoke = async (command, args) => {
    if (command !== 'plugin:event|emit_to') return invoke(command, args)
    const { target, event, payload } = args as EventSentTo
    sent.push(`${event} to ${target.label}`)
    if (event !== RESTART_REQUEST_EVENT) return null
    const answer = editors[target.label]
    if (answer === 'closes') await emit(TauriEvent.WINDOW_DESTROYED)
    else {
      await emit(RESTART_REPLY_EVENT, { id: 'of another question', approved: answer !== 'agrees' })
      await emit(RESTART_REPLY_EVENT, { id: payload.id, approved: answer === 'agrees' })
    }
    return null
  }
  return sent
}

const NO_EDITORS: Record<string, Answer> = {}

test.each([
  ['no editor is open', NO_EDITORS],
  ['each editor agrees', { main: 'agrees', 'editor-2': 'agrees' }],
  ['the editor closes instead of answering', { main: 'closes' }],
  ['the editor closed before it could be asked', { main: 'gone' }]
] satisfies [string, Record<string, Answer>][])('the app restarts when %s', async (_, editors) => {
  await besideEditors(editors)
  expect(await requestRestartApproval()).toBe(true)
})

test('one editor that keeps its documents stops the restart, for those before it too', async () => {
  const sent = await besideEditors({ main: 'agrees', 'editor-2': 'refuses', 'editor-3': 'agrees' })
  expect(await requestRestartApproval()).toBe(false)
  expect(sent).toEqual([
    `${RESTART_REQUEST_EVENT} to main`,
    `${RESTART_REQUEST_EVENT} to editor-2`,
    'quit-cancelled to main'
  ])
})
