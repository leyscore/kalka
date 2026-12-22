import { mockTauriIPC } from './mocks'

interface DesktopCall {
  command: string
  args: unknown
  options?: unknown
}

/** What a command gives back: a value, or what a function makes of the call. */
type Answer = unknown

/** An event a command sends to the channel its caller passed. */
type SendEvent = (event: unknown) => void

/**
 * The desktop shell, answering the commands named in `answers` and refusing any other. It keeps
 * the calls it got, and `events` sends an event to whoever made the last call that listens.
 */
export async function fakeDesktop(answers: Record<string, Answer>) {
  const calls: DesktopCall[] = []
  let listener: SendEvent | undefined
  await mockTauriIPC((command, args, options) => {
    calls.push({ command, args, ...(options !== undefined && { options }) })
    const channel = args as { onEvent?: { onmessage: SendEvent } } | undefined
    if (channel?.onEvent) listener = channel.onEvent.onmessage
    if (!Object.hasOwn(answers, command)) throw new Error(`Unexpected desktop command: ${command}`)
    const answer = answers[command]
    return typeof answer === 'function' ? (answer as (args: unknown) => unknown)(args) : answer
  })
  return {
    calls,
    /** The names of the commands called, in order. */
    commands: () => calls.map(({ command }) => command),
    send: (event: unknown) => {
      if (!listener) throw new Error('Nobody listens to the desktop shell')
      listener(event)
    }
  }
}

/** Has the app believe it runs in this browser until `restore` is called. */
export function pretendNavigator(value: Partial<Navigator>): { restore: () => void } {
  const own = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value })
  return {
    restore: () => {
      if (own) Object.defineProperty(globalThis, 'navigator', own)
      else Reflect.deleteProperty(globalThis, 'navigator')
    }
  }
}

export const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
export const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
