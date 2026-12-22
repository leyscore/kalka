import { afterEach, beforeEach, expect, test } from 'bun:test'

import { useI18n } from '@kalka/vue'

import { toast } from '@/app/shell/ui'
import { checkForAppUpdate } from '@/app/shell/updater/check'
import { UPDATER_WINDOW_LABEL, UPDATER_WINDOW_URL } from '@/app/shell/updater/window'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

const { updates: messages } = useI18n()

function clearToasts() {
  for (const { id } of toast.toasts.value) toast.remove(id)
}
beforeEach(clearToasts)
afterEach(async () => {
  clearToasts()
  await clearTauriMocks()
})

/** The desktop app with these windows open, whose update server gives `answer`; what it was told. */
async function onDesktop(answer: () => object | null, windows = ['main']) {
  const told = new Map<string, unknown>()
  await mockTauriIPC((command, args) => {
    told.set(command, args)
    if (command === 'plugin:updater|check') return answer()
    return command === 'plugin:window|get_all_windows' ? windows : null
  })
  return told
}

const found = () => ({ rid: 4, currentVersion: '1.9.0', version: '2.0.0', rawJson: '{}' })
const offline = () => {
  throw new Error('offline')
}
const said = () => toast.toasts.value.map(({ message }) => message)

test.each([
  ['nothing new', () => null, () => messages.value.upToDate],
  ['a failure', offline, () => messages.value.checkFailed({ error: 'offline' })]
])('%s is told to who asked, and kept quiet at startup', async (_, answer, message) => {
  const told = await onDesktop(answer)
  await checkForAppUpdate({ silent: true, messages })
  expect(said()).toEqual([])
  await checkForAppUpdate({ messages })
  expect(said()).toEqual([message()])
  expect([...told.keys()]).toEqual(['plugin:updater|check'])
})

test('an update opens its own window, even at startup', async () => {
  const told = await onDesktop(found)
  await checkForAppUpdate({ silent: true, messages })
  expect(told.get('plugin:webview|create_webview_window')).toMatchObject({
    options: {
      label: UPDATER_WINDOW_LABEL,
      url: UPDATER_WINDOW_URL,
      title: messages.value.windowTitle
    }
  })
  // That window looks for the update itself, so this one lets go of it.
  expect(told.get('plugin:resources|close')).toEqual({ rid: 4 })
})

test('a second look brings the window already open to the front', async () => {
  const told = await onDesktop(found, ['main', UPDATER_WINDOW_LABEL])
  await checkForAppUpdate({ messages })
  expect(told.has('plugin:window|set_focus')).toBe(true)
  expect(told.has('plugin:webview|create_webview_window')).toBe(false)
})
