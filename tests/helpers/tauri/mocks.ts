import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'

type Answer = (command: string, args: unknown, options?: unknown) => unknown

/** Gives code that runs outside a browser the `window` that the desktop app has. */
export function installTauriMockWindow(): void {
  Object.assign(globalThis, { window: globalThis })
}

/** Answers what the app asks of its desktop side, with the request's options too. */
export async function mockTauriIPC(answer: Answer): Promise<void> {
  installTauriMockWindow()
  mockIPC(answer)
  // `mockIPC` drops the options, where a request's headers are.
  Object.assign(Reflect.get(window, '__TAURI_INTERNALS__'), {
    invoke: async (...call: Parameters<Answer>) => answer(...call)
  })
}

/** Takes the desktop side and the `window` away again. */
export async function clearTauriMocks(): Promise<void> {
  if (!('window' in globalThis)) return
  clearMocks()
  for (const name of ['__TAURI_INTERNALS__', '__TAURI_EVENT_PLUGIN_INTERNALS__', 'window']) {
    Reflect.deleteProperty(globalThis, name)
  }
}
